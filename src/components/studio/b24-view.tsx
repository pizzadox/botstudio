'use client';

// 9-a: раздел «Bitrix24» — интеграция уровня аккаунта (одна на пользователя):
//  a) «Подключение»: URL входящего вебхука (POST /api/b24/integration; 400 —
//     текст ошибки сервера в toast), инлайн-переподключение, отключение через
//     AlertDialog (DELETE);
//  b) «Сотрудники»: синхронизация справочника портала (POST …/sync), список
//     с закреплением (PUT /api/b24/employees) — pinned первыми, бейдж «В конструкторе»;
//  c) «Задачи»: задачи, созданные блоками сценария (GET /api/b24/tasks) — таблица
//     на md+, карточки на мобиле, статус-бейдж по statusLabel, ссылка на портал.
// 5-a: d) «Сбор данных клиента» (intake) — per-bot настройка (Bot.intakeConfig):
//     свитчи сбора + тексты бота, сохранение PUT /api/bots/:id по кнопке.
// Данные — api() + useState/useEffect (как channels-view / areas-view).

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  Link2Off,
  ListChecks,
  Loader2,
  Plug,
  RefreshCw,
  Star,
  UserRound,
  Users,
} from 'lucide-react';
import { api } from '@/lib/client-api';
import { DEFAULT_INTAKE_TEXTS, parseIntakeConfig } from '@/lib/intake';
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { EmptyState } from './empty-state';

// ─── Типы ответов /api/b24 (контракт бэкенда 9-a) ──────────────────────────────

interface B24Integration {
  id: string;
  portal: string;
  restUserId: string;
  label: string | null;
  active: boolean;
  lastStatus: string | null;
  lastSyncAt: string | null;
  createdAt: string;
  webhookMask: string;
  hasWebhook: boolean;
}

interface B24Stats {
  employees: number;
  tasks: number;
  openTasks: number;
}

interface B24Employee {
  b24UserId: number;
  name: string;
  position: string | null;
  pinned: boolean;
}

interface B24Task {
  id: string;
  taskId: number;
  title: string;
  status: string;
  statusLabel: string;
  responsibleUserId: number;
  responsibleName: string;
  taskUrl: string | null;
  completionDelivered: boolean;
  createdAt: string;
  conversationId: string | null;
  botName: string | null;
}

// ─── Хелперы ───────────────────────────────────────────────────────────────────

/** Порядок как на сервере (employees GET): закреплённые первыми, далее по имени */
function sortEmployees(list: B24Employee[]): B24Employee[] {
  return [...list].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name, 'ru')
  );
}

function fmtDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Ссылка на задачу строится сервером из портала; на всякий случай — только http(s) */
function isHttpUrl(url: string | null | undefined): url is string {
  return !!url && (url.startsWith('https://') || url.startsWith('http://'));
}

/** Цвета статусов задачи — tint-паттерн проекта (bg-*-500/10 + text-*-800 + border-*-500/30,
 *  dark-пары /15 + text-*-300); ключ — код статуса Bitrix24 */
const TASK_STATUS_BADGES: Record<string, string> = {
  '1': 'bg-slate-500/10 text-slate-700 border-slate-500/30 dark:bg-slate-500/15 dark:text-slate-300',
  '2': 'bg-amber-500/10 text-amber-800 border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
  '3': 'bg-teal-500/10 text-teal-800 border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300',
  '4': 'bg-violet-500/10 text-violet-800 border-violet-500/30 dark:bg-violet-500/15 dark:text-violet-300',
  '5': 'bg-emerald-500/10 text-emerald-800 border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
  '6': 'bg-orange-500/10 text-orange-800 border-orange-500/30 dark:bg-orange-500/15 dark:text-orange-300',
  '7': 'bg-rose-500/10 text-rose-800 border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300',
};
const TASK_STATUS_FALLBACK =
  'bg-slate-500/10 text-slate-600 border-slate-500/30 dark:bg-slate-500/15 dark:text-slate-300';

/** Запросы к порталу (profile/scope, user.get) могут занять больше 30с дефолта api() */
const PORTAL_TIMEOUT_MS = 60_000;

// ─── Мелкие презентационные компоненты ─────────────────────────────────────────

function SectionHeading({
  id,
  icon: Icon,
  title,
  hint,
  className,
}: {
  id: string;
  icon: typeof Plug;
  title: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <h2 id={id} className="flex items-center gap-2 text-base font-semibold tracking-tight sm:text-lg">
        <Icon className="h-4 w-4 shrink-0 text-primary sm:h-5 sm:w-5" aria-hidden />
        {title}
      </h2>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{hint}</p>}
    </div>
  );
}

/** Бейдж состояния вебхука: «OK» (lastStatus начинается с OK) или «Ошибка» */
function StatusBadge({ status }: { status: string | null }) {
  if (!status) {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        Не проверялся
      </Badge>
    );
  }
  const ok = status.startsWith('OK');
  return (
    <Badge
      variant="outline"
      title={status}
      className={cn(
        'gap-1',
        ok
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
          : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'
      )}
    >
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
      )}
      {ok ? 'OK' : 'Ошибка'}
    </Badge>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card/60 px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  );
}

function StatChip({ icon: Icon, label, value }: { icon: typeof Plug; label: string; value: number }) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card/60 px-2.5 text-xs">
      <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      <span className="text-muted-foreground">{label}:</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </span>
  );
}

/** Форма вебхука — общая для первого подключения и переподключения */
function WebhookForm({
  id,
  url,
  onUrlChange,
  busy,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  id: string;
  url: string;
  onUrlChange: (v: string) => void;
  busy: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: (e: FormEvent) => void;
  onCancel?: () => void;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <form onSubmit={onSubmit} className="space-y-2" noValidate>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        URL входящего вебхука
      </Label>
      <Input
        id={id}
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://portal.bitrix24.ru/rest/42/код/"
        value={url}
        onChange={(e) => onUrlChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
      />
      <p id={hintId} className="text-xs text-muted-foreground">
        Битрикс24 → Профиль → Разработчикам → Другое → Входящий вебхук. Отметьте права «Задачи»
        (task) и «Пользователи» (user).
      </p>
      {error && (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="submit" disabled={busy || !url.trim().startsWith('http')} aria-label={submitLabel}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Отмена
          </Button>
        )}
      </div>
    </form>
  );
}

/** Внешняя ссылка на задачу в портале; на мобиле — касаемая (44px) */
function TaskLink({ url, title }: { url: string; title: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={`Открыть задачу «${title}» на портале Bitrix24`}
      title="Открыть на портале"
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8"
    >
      <ExternalLink className="h-4 w-4" aria-hidden />
    </a>
  );
}

function StatusBadgeForTask({ task }: { task: B24Task }) {
  return (
    <Badge
      variant="outline"
      className={cn('whitespace-nowrap', TASK_STATUS_BADGES[task.status] ?? TASK_STATUS_FALLBACK)}
    >
      {task.statusLabel}
    </Badge>
  );
}

// ─── 5-a: Сбор данных клиента (intake, per-bot) ─────────────────────────────────

/** Выбранный бот для карточки intake (из app-root — как lightBot/editorBot) */
export interface B24IntakeBot {
  id: string;
  name: string;
  /** JSON IntakeConfig (null/undefined — не настроен, берём дефолты) */
  intakeConfig?: string | null;
}

/** Локальная форма до нажатия «Сохранить» (автосохранения нет) */
interface IntakeForm {
  enabled: boolean;
  askName: boolean;
  askPhone: boolean;
  requirePhone: boolean;
  askEmail: boolean;
  createContact: boolean;
  texts: { greeting: string; name: string; phone: string; email: string; thanks: string };
}

/** Safe-парс Bot.intakeConfig → форма (parseIntakeConfig сам ловит битый JSON) */
function intakeFormFromConfig(raw: string | null | undefined): IntakeForm {
  const cfg = parseIntakeConfig(raw);
  return {
    enabled: cfg.enabled,
    askName: cfg.askName,
    askPhone: cfg.askPhone,
    requirePhone: cfg.requirePhone,
    askEmail: cfg.askEmail,
    createContact: cfg.createContact,
    texts: {
      greeting: cfg.texts.greeting ?? '',
      name: cfg.texts.name ?? '',
      phone: cfg.texts.phone ?? '',
      email: cfg.texts.email ?? '',
      thanks: cfg.texts.thanks ?? '',
    },
  };
}

/** Строка-переключатель карточки intake (bordered-ряд: тач ≥44px на мобиле) */
function IntakeToggleRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3 rounded-lg border p-3', disabled && 'opacity-60')}>
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm">
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </div>
  );
}

/** Карточка «Сбор данных клиента»: свитчи + collapsible-тексты + «Сохранить» (PUT) */
function IntakeCard({ bot, onSaved }: { bot: B24IntakeBot; onSaved?: (intakeConfig: string) => void }) {
  const [form, setForm] = useState<IntakeForm>(() => intakeFormFromConfig(bot.intakeConfig));
  const [saving, setSaving] = useState(false);
  const [textsOpen, setTextsOpen] = useState(false);
  // Синхронный guard от двойного submit (паттерн channels-view IMP-FE-34-16)
  const busyRef = useRef(false);

  // Смена бота или обновление конфига (после сохранения) → перечитываем форму
  useEffect(() => {
    setForm(intakeFormFromConfig(bot.intakeConfig));
  }, [bot.id, bot.intakeConfig]);

  const patch = (p: Partial<IntakeForm>) => setForm((f) => ({ ...f, ...p }));
  const patchText = (key: keyof IntakeForm['texts']) => (v: string) =>
    setForm((f) => ({ ...f, texts: { ...f.texts, [key]: v } }));

  /** PUT /api/bots/:id { intakeConfig } — сервер нормализует и отвечает эхом конфига */
  const save = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    const payload = {
      enabled: form.enabled,
      askName: form.askName,
      askPhone: form.askPhone,
      requirePhone: form.requirePhone,
      askEmail: form.askEmail,
      createContact: form.createContact,
      texts: {
        greeting: form.texts.greeting.trim() || undefined,
        name: form.texts.name.trim() || undefined,
        phone: form.texts.phone.trim() || undefined,
        email: form.texts.email.trim() || undefined,
        thanks: form.texts.thanks.trim() || undefined,
      },
    };
    try {
      const d = await api<{ bot: { intakeConfig?: string | null } }>(`/api/bots/${bot.id}`, {
        method: 'PUT',
        body: JSON.stringify({ intakeConfig: payload }),
      });
      // Эхо сервера (нормализованный JSON) — app-root обновляет currentBot,
      // чтобы конфиг «пережил» переход между разделами без повторного GET
      onSaved?.(d.bot?.intakeConfig ?? JSON.stringify(payload));
      toast({ title: 'Настройки сбора данных сохранены' });
    } catch (err) {
      toast({
        title: 'Не удалось сохранить настройки',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      });
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="glass space-y-4 rounded-2xl p-4 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          <UserRound className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <h3 className="font-medium">Бот «{bot.name}»</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            До запуска сценария бот спросит данные клиента — они попадут в карточку клиента и
            в переменные {'{{client.name}}'}, {'{{client.phone}}'}, {'{{client.email}}'}.
          </p>
        </div>
      </div>

      <IntakeToggleRow
        id="intake-enabled"
        label="Собирать данные при первом обращении"
        checked={form.enabled}
        onCheckedChange={(v) => patch({ enabled: v })}
      />

      {form.enabled && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <IntakeToggleRow
              id="intake-ask-name"
              label="Спрашивать имя"
              checked={form.askName}
              onCheckedChange={(v) => patch({ askName: v })}
            />
            <IntakeToggleRow
              id="intake-ask-phone"
              label="Спрашивать телефон"
              checked={form.askPhone}
              onCheckedChange={(v) => patch({ askPhone: v })}
            />
            <IntakeToggleRow
              id="intake-require-phone"
              label="Требовать телефон"
              hint="Иначе клиент может пропустить вопрос словом «пропустить»"
              checked={form.requirePhone}
              disabled={!form.askPhone}
              onCheckedChange={(v) => patch({ requirePhone: v })}
            />
            <IntakeToggleRow
              id="intake-ask-email"
              label="Спрашивать почту"
              checked={form.askEmail}
              onCheckedChange={(v) => patch({ askEmail: v })}
            />
            <IntakeToggleRow
              id="intake-create-contact"
              label="Создавать контакт в Bitrix24"
              hint="По собранным данным создаётся или обновляется контакт CRM"
              checked={form.createContact}
              onCheckedChange={(v) => patch({ createContact: v })}
            />
          </div>

          <Collapsible open={textsOpen} onOpenChange={setTextsOpen} className="rounded-xl border">
            <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 p-3 text-left text-sm font-medium transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Тексты бота
              <ChevronDown
                className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', textsOpen && 'rotate-180')}
                aria-hidden
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="intake-text-greeting" className="text-xs font-medium text-muted-foreground">
                    Приветствие (первое сообщение бота)
                  </Label>
                  <Textarea
                    id="intake-text-greeting"
                    rows={2}
                    maxLength={300}
                    value={form.texts.greeting}
                    onChange={(e) => patchText('greeting')(e.target.value)}
                    placeholder={DEFAULT_INTAKE_TEXTS.greeting}
                    className="text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="intake-text-name" className="text-xs font-medium text-muted-foreground">
                    Вопрос имени
                  </Label>
                  <Textarea
                    id="intake-text-name"
                    rows={2}
                    maxLength={300}
                    value={form.texts.name}
                    onChange={(e) => patchText('name')(e.target.value)}
                    placeholder={DEFAULT_INTAKE_TEXTS.name}
                    className="text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="intake-text-phone" className="text-xs font-medium text-muted-foreground">
                    Вопрос телефона
                  </Label>
                  <Textarea
                    id="intake-text-phone"
                    rows={2}
                    maxLength={300}
                    value={form.texts.phone}
                    onChange={(e) => patchText('phone')(e.target.value)}
                    placeholder={DEFAULT_INTAKE_TEXTS.phone}
                    className="text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="intake-text-email" className="text-xs font-medium text-muted-foreground">
                    Вопрос почты
                  </Label>
                  <Textarea
                    id="intake-text-email"
                    rows={2}
                    maxLength={300}
                    value={form.texts.email}
                    onChange={(e) => patchText('email')(e.target.value)}
                    placeholder={DEFAULT_INTAKE_TEXTS.email}
                    className="text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="intake-text-thanks" className="text-xs font-medium text-muted-foreground">
                    Финальная фраза
                  </Label>
                  <Textarea
                    id="intake-text-thanks"
                    rows={2}
                    maxLength={300}
                    value={form.texts.thanks}
                    onChange={(e) => patchText('thanks')(e.target.value)}
                    placeholder={DEFAULT_INTAKE_TEXTS.thanks}
                    className="text-sm"
                  />
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Пустое поле — стандартный текст бота. Поддерживаются переменные вида {'{{client.name}}'}.
              </p>
            </CollapsibleContent>
          </Collapsible>
        </>
      )}

      <div className="flex items-center justify-end border-t pt-4">
        <Button onClick={() => void save()} disabled={saving} className="h-11 sm:h-9">
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Сохранить
        </Button>
      </div>
    </div>
  );
}

// ─── Вью ───────────────────────────────────────────────────────────────────────

export default function B24View({
  onBack,
  bot,
  onIntakeSaved,
}: {
  onBack: () => void;
  /** 5-a: выбранный на дашборде бот — для карточки «Сбор данных клиента» */
  bot?: B24IntakeBot;
  /** 5-a: эхо сохранённого intakeConfig → app-root обновляет currentBot */
  onIntakeSaved?: (intakeConfig: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [integration, setIntegration] = useState<B24Integration | null>(null);
  const [stats, setStats] = useState<B24Stats>({ employees: 0, tasks: 0, openTasks: 0 });
  const [employees, setEmployees] = useState<B24Employee[]>([]);
  const [tasks, setTasks] = useState<B24Task[]>([]);

  // подключение / переподключение
  const [webhook, setWebhook] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [reconnectOpen, setReconnectOpen] = useState(false);

  // отключение (AlertDialog)
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // сотрудники
  const [syncing, setSyncing] = useState(false);
  const [pinBusyId, setPinBusyId] = useState<number | null>(null);

  // Синхронные guard'ы от двойного submit (паттерн channels-view IMP-FE-34-16)
  const busyRef = useRef(false);
  const deletingRef = useRef(false);
  const pinBusyRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    try {
      const [int, emp, tsk] = await Promise.all([
        api<{ integration: B24Integration | null; stats: B24Stats }>('/api/b24/integration'),
        api<{ employees: B24Employee[] }>('/api/b24/employees'),
        api<{ tasks: B24Task[] }>('/api/b24/tasks'),
      ]);
      if (!mountedRef.current) return;
      setIntegration(int.integration);
      setStats(int.stats ?? { employees: 0, tasks: 0, openTasks: 0 });
      setEmployees(sortEmployees(emp.employees ?? []));
      setTasks(tsk.tasks ?? []);
    } catch {
      if (!mountedRef.current) return;
      toast({ title: 'Не удалось загрузить данные Bitrix24', variant: 'destructive' });
    } finally {
      if (mountedRef.current) setLoading(false);
    }
    // toast — модульная функция (@/hooks/use-toast), в зависимости не нужна
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  /** Подключить / переподключить портал: POST { webhookUrl }; 400 — текст сервера в toast и под полем */
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const webhookUrl = webhook.trim();
    if (!webhookUrl) return;
    busyRef.current = true;
    setConnecting(true);
    setConnectError(null);
    try {
      const d = await api<{ integration: B24Integration }>('/api/b24/integration', {
        method: 'POST',
        body: JSON.stringify({ webhookUrl }),
        timeoutMs: PORTAL_TIMEOUT_MS,
      });
      setIntegration(d.integration);
      setWebhook('');
      setReconnectOpen(false);
      toast({
        title: `Портал ${d.integration.portal} подключён`,
        description: 'Загрузите сотрудников кнопкой «Синхронизировать»',
      });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось подключить портал';
      setConnectError(msg);
      toast({ title: 'Не удалось подключить Bitrix24', description: msg, variant: 'destructive' });
    } finally {
      busyRef.current = false;
      setConnecting(false);
    }
  };

  /** Отключить интеграцию: DELETE — диалог закрывается только после ответа сервера */
  const disconnect = async () => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDisconnecting(true);
    try {
      await api('/api/b24/integration', { method: 'DELETE' });
      setDisconnectOpen(false);
      setReconnectOpen(false);
      toast({ title: 'Bitrix24 отключён' });
      await load();
    } catch {
      toast({ title: 'Не удалось отключить интеграцию', variant: 'destructive' });
    } finally {
      deletingRef.current = false;
      setDisconnecting(false);
    }
  };

  /** Сотрудники портала: POST sync → user.get → B24Employee; toast с числом */
  const syncEmployees = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const d = await api<{ ok: boolean; synced: number }>('/api/b24/integration/sync', {
        method: 'POST',
        timeoutMs: PORTAL_TIMEOUT_MS,
      });
      toast({ title: `Сотрудники синхронизированы: ${d.synced}` });
      await load();
    } catch (err) {
      toast({
        title: 'Не удалось синхронизировать сотрудников',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setSyncing(false);
    }
  };

  /** Закрепить/открепить сотрудника: оптимистично, список пересортировывается (pinned первыми) */
  const togglePin = async (emp: B24Employee) => {
    if (pinBusyRef.current !== null) return;
    pinBusyRef.current = emp.b24UserId;
    setPinBusyId(emp.b24UserId);
    const next = !emp.pinned;
    const patch = (pinned: boolean) =>
      sortEmployees(employees.map((x) => (x.b24UserId === emp.b24UserId ? { ...x, pinned } : x)));
    setEmployees(patch(next));
    try {
      await api('/api/b24/employees', {
        method: 'PUT',
        body: JSON.stringify({ b24UserId: emp.b24UserId, pinned: next }),
      });
    } catch (err) {
      setEmployees(patch(!next));
      toast({
        title: 'Не удалось изменить закрепление',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      });
    } finally {
      pinBusyRef.current = null;
      setPinBusyId(null);
    }
  };

  return (
    // Каркас как у списочных представлений: фиксированная glass-шапка, прокручивается контент
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b glass-strong px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11 sm:h-9 sm:w-9 shrink-0"
          onClick={onBack}
          aria-label="Назад"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight sm:text-2xl">
            <Building2 className="h-5 w-5 shrink-0 text-primary sm:h-6 sm:w-6" aria-hidden />
            Bitrix24
          </h1>
          <p className="truncate text-xs text-muted-foreground sm:text-sm">
            Интеграция портала: задачи, сотрудники и CRM
          </p>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-8 overflow-y-auto p-4 sm:p-6 lg:p-8">
        {/* ─── Подключение ─── */}
        <section aria-labelledby="b24-conn-title" className="space-y-3">
          <SectionHeading
            id="b24-conn-title"
            icon={Plug}
            title="Подключение"
            hint="Входящий вебхук портала: от имени его владельца создаются задачи и ищутся контакты в CRM"
          />

          {loading ? (
            <div className="glass space-y-3 rounded-2xl p-4 sm:p-6" role="status" aria-live="polite">
              <p className="sr-only">Загрузка интеграции…</p>
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-72" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Skeleton className="h-14" />
                <Skeleton className="h-14" />
                <Skeleton className="h-14" />
              </div>
            </div>
          ) : !integration ? (
            <div className="glass space-y-4 rounded-2xl p-4 sm:p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Building2 className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0">
                  <h3 className="font-medium">Портал не подключён</h3>
                  <p className="text-sm text-muted-foreground">
                    Подключите Bitrix24 по входящему вебхуку — блок «Задача Bitrix24» в конструкторе,
                    справочник сотрудников и поиск клиентов в CRM станут доступны.
                  </p>
                </div>
              </div>
              <div className="border-t pt-4">
                <WebhookForm
                  id="b24-webhook"
                  url={webhook}
                  onUrlChange={(v) => {
                    setWebhook(v);
                    setConnectError(null);
                  }}
                  busy={connecting}
                  error={connectError}
                  submitLabel="Подключить"
                  onSubmit={(e) => void connect(e)}
                />
              </div>
            </div>
          ) : (
            <div className="glass space-y-4 rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <Building2 className="h-5 w-5" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="break-all font-mono text-base font-semibold">{integration.portal}</code>
                      <StatusBadge status={integration.lastStatus} />
                      {integration.label && (
                        <Badge variant="secondary" className="max-w-full truncate">
                          {integration.label}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground" title={integration.lastStatus ?? undefined}>
                      {integration.lastStatus ?? 'Статус вебхука неизвестен — переподключите портал'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className="h-11 sm:h-9"
                    onClick={() => {
                      setReconnectOpen((v) => !v);
                      setConnectError(null);
                    }}
                    aria-expanded={reconnectOpen}
                    aria-controls="b24-reconnect-form"
                    disabled={connecting || disconnecting}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden />
                    Переподключить
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-9"
                    onClick={() => setDisconnectOpen(true)}
                    disabled={disconnecting}
                  >
                    {disconnecting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <Link2Off className="h-4 w-4" aria-hidden />
                    )}
                    Отключить
                  </Button>
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Detail label="Вебхук">
                  <code className="font-mono text-sm">{integration.webhookMask || '—'}</code>
                </Detail>
                <Detail label="Последняя синхронизация">
                  {fmtDateTime(integration.lastSyncAt) ?? 'ещё не было'}
                </Detail>
                <Detail label="Подключено">{fmtDate(integration.createdAt) ?? '—'}</Detail>
              </dl>

              <div className="flex flex-wrap gap-2" aria-label="Сводка по интеграции">
                <StatChip icon={Users} label="Сотрудников" value={stats.employees} />
                <StatChip icon={ListChecks} label="Задач" value={stats.tasks} />
                <StatChip icon={CalendarClock} label="Открытых задач" value={stats.openTasks} />
              </div>

              {reconnectOpen && (
                <div id="b24-reconnect-form" className="border-t pt-4">
                  <h3 className="mb-2 text-sm font-medium">Переподключить портал</h3>
                  <WebhookForm
                    id="b24-webhook-reconnect"
                    url={webhook}
                    onUrlChange={(v) => {
                      setWebhook(v);
                      setConnectError(null);
                    }}
                    busy={connecting}
                    error={connectError}
                    submitLabel="Переподключить"
                    onSubmit={(e) => void connect(e)}
                    onCancel={() => {
                      setReconnectOpen(false);
                      setConnectError(null);
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </section>

        {/* ─── 5-a: Сбор данных клиента (per-bot) ─── */}
        <section aria-labelledby="b24-intake-title" className="space-y-3">
          <SectionHeading
            id="b24-intake-title"
            icon={UserRound}
            title="Сбор данных клиента"
            hint="До запуска сценария бот спрашивает имя, телефон и почту — данные попадают в переменные и CRM"
          />
          {!bot ? (
            <div className="glass flex items-start gap-3 rounded-2xl p-4 sm:p-6">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <UserRound className="h-5 w-5" aria-hidden />
              </div>
              <div className="min-w-0">
                <h3 className="font-medium">Бот не выбран</h3>
                <p className="text-sm text-muted-foreground">
                  Выберите бота на дашборде — сбор данных настраивается отдельно для каждого бота.
                </p>
              </div>
            </div>
          ) : (
            <IntakeCard bot={bot} onSaved={onIntakeSaved} />
          )}
        </section>

        {/* ─── Сотрудники ─── */}
        <section aria-labelledby="b24-emp-title" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <SectionHeading
              id="b24-emp-title"
              icon={Users}
              title="Сотрудники"
              hint="Справочник портала для поля «Ответственный» в конструкторе. Звёздочка закрепляет сотрудника вверху списка."
            />
            <Button
              className="h-11 sm:h-9"
              onClick={() => void syncEmployees()}
              disabled={!integration || syncing}
              aria-label="Синхронизировать сотрудников портала"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden />
              )}
              Синхронизировать
            </Button>
          </div>

          {!integration ? (
            <EmptyState
              icon={Users}
              title="Сотрудники появятся после подключения"
              hint="Подключите портал в секции «Подключение» и нажмите «Синхронизировать»."
              className="m-0 flex-none"
            />
          ) : loading ? (
            <div role="status" aria-live="polite">
              <p className="sr-only">Загрузка сотрудников…</p>
              <ul className="divide-y rounded-xl border bg-card/60" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="flex items-center gap-3 px-3 py-2">
                    <Skeleton className="h-8 w-8 rounded-full" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-56" />
                    </div>
                    <Skeleton className="h-8 w-8" />
                  </li>
                ))}
              </ul>
            </div>
          ) : employees.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Справочник пуст"
              hint="Нажмите «Синхронизировать», чтобы загрузить сотрудников портала из Bitrix24."
              className="m-0 flex-none"
            />
          ) : (
            <ul
              className="max-h-96 divide-y overflow-y-auto rounded-xl border bg-card/60"
              aria-label="Сотрудники портала"
            >
              {employees.map((emp) => {
                const busy = pinBusyId === emp.b24UserId;
                const pinLabel = emp.pinned
                  ? `Открепить сотрудника «${emp.name}»`
                  : `Закрепить сотрудника «${emp.name}»`;
                return (
                  <li key={emp.b24UserId} className="flex min-h-11 items-center gap-3 px-3 py-2">
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold uppercase text-primary"
                    >
                      {(emp.name || '?').trim().charAt(0)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{emp.name}</span>
                        {emp.pinned && (
                          <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                            В конструкторе
                          </Badge>
                        )}
                      </div>
                      {emp.position && (
                        <p className="truncate text-xs text-muted-foreground" title={emp.position}>
                          {emp.position}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void togglePin(emp)}
                      disabled={busy}
                      aria-pressed={emp.pinned}
                      aria-label={pinLabel}
                      title={emp.pinned ? 'Открепить (убрать из закреплённых)' : 'Закрепить в конструкторе'}
                      className={cn(
                        'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                        emp.pinned
                          ? 'text-amber-600 hover:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/15'
                          : 'text-muted-foreground hover:bg-primary/10 hover:text-foreground dark:hover:bg-primary/15'
                      )}
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <Star className={cn('h-4 w-4', emp.pinned && 'fill-current')} aria-hidden />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* ─── Задачи ─── */}
        <section aria-labelledby="b24-tasks-title" className="space-y-3">
          <SectionHeading
            id="b24-tasks-title"
            icon={ListChecks}
            title="Задачи"
            hint="Создаются блоком «Задача Bitrix24» в конструкторе. Комментарии и завершение задачи приходят клиенту в чат."
          />

          {loading ? (
            <div className="glass rounded-xl p-2" role="status" aria-live="polite">
              <p className="sr-only">Загрузка задач…</p>
              <div className="space-y-2 p-2" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            </div>
          ) : tasks.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="Задач пока нет"
              hint="Задачи появятся, когда сценарий создаст первую."
              className="m-0 flex-none"
            />
          ) : (
            <>
              {/* Таблица — md+ */}
              <div className="glass hidden overflow-hidden rounded-xl md:block">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    Задачи Bitrix24, созданные сценариями: номер, название, статус, ответственный, дата создания
                  </caption>
                  <thead>
                    <tr className="border-b bg-primary/10 text-left text-[11px] uppercase tracking-wide text-muted-foreground dark:bg-primary/15">
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        №
                      </th>
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Задача
                      </th>
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Статус
                      </th>
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Ответственный
                      </th>
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Создана
                      </th>
                      <th scope="col" className="px-2 py-2.5">
                        <span className="sr-only">Открыть на портале</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((t) => (
                      <tr key={t.id} className="border-b transition-colors last:border-b-0 hover:bg-muted/40">
                        <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{t.taskId}</td>
                        <td className="max-w-[320px] px-4 py-2.5">
                          <div className="truncate font-medium" title={t.title}>
                            {t.title}
                          </div>
                          {t.botName && (
                            <div className="truncate text-xs text-muted-foreground">Бот: {t.botName}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadgeForTask task={t} />
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">{t.responsibleName || '—'}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                          {fmtDateTime(t.createdAt) ?? '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {isHttpUrl(t.taskUrl) ? (
                            <TaskLink url={t.taskUrl} title={t.title} />
                          ) : (
                            <span className="px-2 text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Карточки — мобильные */}
              <ul className="grid gap-3 md:hidden" aria-label="Задачи Bitrix24">
                {tasks.map((t) => (
                  <li key={t.id} className="glass space-y-2 rounded-xl p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs tabular-nums text-muted-foreground">
                          #{t.taskId}
                          {t.botName ? ` · ${t.botName}` : ''}
                        </div>
                        <div className="break-words font-medium leading-snug">{t.title}</div>
                      </div>
                      {isHttpUrl(t.taskUrl) && <TaskLink url={t.taskUrl} title={t.title} />}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadgeForTask task={t} />
                      <span className="text-xs text-muted-foreground">{t.responsibleName || '—'}</span>
                    </div>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      Создана: {fmtDateTime(t.createdAt) ?? '—'}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      {/* Отключение — с подтверждением */}
      <AlertDialog open={disconnectOpen} onOpenChange={(o) => !o && !disconnecting && setDisconnectOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отключить Bitrix24?</AlertDialogTitle>
            <AlertDialogDescription>
              Интеграция с порталом «{integration?.portal}» будет удалена вместе со справочником сотрудников
              и историей задач. Блоки «Задача Bitrix24» в сценариях перестанут создавать задачи до
              повторного подключения.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnecting}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60"
              disabled={disconnecting}
              onClick={(e) => {
                // Radix закрывает диалог на клик — держим открытым до ответа сервера
                e.preventDefault();
                void disconnect();
              }}
            >
              {disconnecting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Отключить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
