'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import { VisuallyHidden } from '@radix-ui/react-visually-hidden';
import {
  AlertTriangle,
  Braces,
  ChevronLeft,
  LayoutTemplate,
  Loader2,
  MessageSquareText,
  Radio,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  MarkerType,
  type Connection,
  type Edge,
  type XYPosition,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { api } from '@/lib/client-api';
import { NODE_META } from '@/lib/flow-types';
import type { Flow, FlowNode, FlowNodeData, FlowNodeType } from '@/lib/flow-types';
// Шаблоны сценариев: реестр карточек для диалога «Шаблоны» в шапке редактора
import { FLOW_TEMPLATES } from '@/lib/flow-templates';
import type { FlowTemplateId } from '@/lib/flow-templates';
import type { BotDetail } from '@/lib/studio-types';
import { flowNodeTypes, type FlowCardNode } from './flow-node';
import { flowEdgeTypes } from './flow-edge';
import NodePalette, { NodePaletteStrip } from './node-palette';
import NodeInspector from './node-inspector';
import TestChat from './test-chat';
import { VariableCatalog } from './variable-picker';
import { Badge } from '@/components/ui/badge';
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
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

function defaultDataFor(type: FlowNodeType): FlowNodeData {
  switch (type) {
    case 'message':
      return { label: 'Сообщение', text: 'Введите текст сообщения…' };
    case 'question':
      return { label: 'Вопрос', text: 'Как вас зовут?', variable: 'имя' };
    case 'buttons':
      return {
        label: 'Меню',
        text: 'Выберите вариант:',
        buttons: [
          { id: `b_${Math.random().toString(36).slice(2, 8)}`, text: 'Вариант 1' },
          { id: `b_${Math.random().toString(36).slice(2, 8)}`, text: 'Вариант 2' },
        ],
      };
    case 'condition':
      return { label: 'Условие', condition: { left: '', op: 'eq', right: '' } };
    case 'ai':
      return {
        label: 'ИИ-ответ',
        prompt: 'Ты — вежливый бот техподдержки. Отвечай кратко и по делу.',
        knowledge: '',
        useMemory: true,
      };
    case 'http':
      return { label: 'HTTP-запрос', url: 'https://', method: 'GET' };
    case 'delay':
      return { label: 'Пауза', seconds: 1 };
    case 'handoff':
      return { label: 'Оператор', text: 'Передаю диалог живому оператору…' };
    case 'end':
      return { label: 'Конец' };
    default:
      return { label: NODE_META[type].title };
  }
}

// IMP-34-FE29: MediaQueryList кэшируется на уровне модуля — один объект (и один native-
// листенер) на запрос, а не новый mql на каждый subscribe/unsubscribe пары компонентов.
const mqlCache = new Map<string, MediaQueryList>();
function getMql(query: string): MediaQueryList {
  let mql = mqlCache.get(query);
  if (!mql) {
    mql = window.matchMedia(query);
    mqlCache.set(query, mql);
  }
  return mql;
}

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onStoreChange) => {
      const m = getMql(query);
      m.addEventListener('change', onStoreChange);
      return () => m.removeEventListener('change', onStoreChange);
    },
    () => getMql(query).matches,
    () => false
  );
}

// IMP-F24: карта цветов MiniMap вынесена на уровень модуля — не пересоздаётся на каждый рендер
const NODE_COLOR_MAP: Record<string, string> = {
  start: '#10b981',
  message: '#14b8a6',
  question: '#06b6d4',
  buttons: '#f59e0b',
  condition: '#f97316',
  ai: '#8b5cf6',
  http: '#d946ef',
  action: '#65a30d',
  delay: '#64748b',
  handoff: '#f43f5e',
  end: '#64748b',
};
const DEFAULT_NODE_COLOR = '#94a3b8';

// IMP-F25: скелетон загрузки канваса — композиция повторяет форму реальной карточки узла
function FlowCardSkeleton({ className }: { className?: string }) {
  return (
    // IMP-28-FEB: скелетон синхронизирован с полупрозрачным узлом (flow-node)
    <div className={cn('w-56 rounded-lg border bg-card/85 shadow-sm sm:w-60 dark:bg-card/90', className)}>
      <div className="flex items-center gap-2 rounded-t-[7px] border-b bg-muted/50 p-2.5 dark:bg-muted/40">
        <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-1">
          <Skeleton className="h-2.5 w-3/4" />
          <Skeleton className="h-2 w-1/2" />
        </div>
      </div>
      <div className="space-y-1.5 p-2.5">
        <Skeleton className="h-2.5 w-full" />
        <Skeleton className="h-2.5 w-2/3" />
      </div>
    </div>
  );
}

function CanvasSkeleton() {
  return (
    <div role="status" className="relative h-full w-full overflow-hidden">
      <FlowCardSkeleton className="absolute left-[8%] top-[10%]" />
      <FlowCardSkeleton className="absolute left-[40%] top-[34%] hidden sm:block" />
      <FlowCardSkeleton className="absolute left-[14%] top-[58%]" />
      <span className="sr-only">Загружаем сценарий…</span>
    </div>
  );
}

/** Скелетон колонки палитры на время загрузки сценария (9 блоков, как в реальной палитре) */
function PaletteSkeleton() {
  return (
    <div aria-hidden="true" className="flex h-full flex-col gap-1.5 overflow-hidden p-3">
      <Skeleton className="h-3.5 w-28 shrink-0" />
      {Array.from({ length: 9 }, (_, i) => (
        <Skeleton key={i} className="h-[52px] w-full shrink-0 rounded-lg" />
      ))}
    </div>
  );
}

/** IMP-FE21-01: карточка ошибки загрузки сценария вместо пустого канваса */
function LoadErrorCard({ message, onRetry, onBack }: { message: string; onRetry: () => void; onBack: () => void }) {
  return (
    <div
      role="alert"
      className="flex h-full w-full items-center justify-center bg-muted/40 p-4"
    >
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="font-medium">Не удалось загрузить сценарий</p>
        <p className="mt-1 break-words text-sm text-muted-foreground">
          {message.length > 140 ? `${message.slice(0, 140)}…` : message}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Редактирование заблокировано, чтобы автосохранение не затёрло текущий сценарий бота.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <Button size="sm" onClick={onRetry}>Повторить</Button>
          <Button size="sm" variant="outline" onClick={onBack}>На дашборд</Button>
        </div>
      </div>
    </div>
  );
}

/** Снапшот для отмены удаления блока (IMP-FE21-03): полные массивы до удаления */
interface DeleteSnapshot {
  label: string;
  selectId: string | null;
  nodes: FlowCardNode[];
  edges: Edge[];
}

function EditorInner({
  bot,
  onBack,
  onRenamed,
  onOpenInbox,
}: {
  bot: { id: string; name: string; status: string };
  onBack: () => void;
  onRenamed: (name: string, status: string) => void;
  onOpenInbox?: () => void;
}) {
  const { screenToFlowPosition, fitView } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowCardNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState(bot.name);
  const [status, setStatus] = useState(bot.status);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [testOpen, setTestOpen] = useState(false);
  // 5-a: Sheet-справочник переменных (кнопка «Переменные» в шапке редактора)
  const [varsOpen, setVarsOpen] = useState(false);
  // Шаблоны сценариев: диалог выбора + подтверждение замены текущего сценария
  const [tplOpen, setTplOpen] = useState(false);
  const [tplTarget, setTplTarget] = useState<FlowTemplateId | null>(null);
  const [tplBusy, setTplBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  // IMP-FE21-01: ошибка загрузки сценария — канвас заменяется error-карточкой,
  // автосейв и правки заблокированы, чтобы не перезаписать реальный сценарий пустым
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadedRef = useRef(false);
  // IMP-FE21-03: снапшот последнего удаления блока (заменяется каждым новым удалением)
  const deleteSnapshotRef = useRef<DeleteSnapshot | null>(null);
  // Счётчик попыток загрузки: перезагрузка по «Повторить» инвалидирует предыдущий запрос
  const loadSeqRef = useRef(0);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  // IMP-34-D11: боковой инспектор и «широкая» раскладка — от lg (1024), не от 1440
  const isWide = useMediaQuery('(min-width: 1024px)');
  // ФИКС-МОБИЛКА: на сенсорных экранах перетаскивание узлов отключено — свайп
  // по карточке панорамирует канвас (иначе жест «умирал» в drag узла), тап по
  // карточке по-прежнему открывает инспектор.
  const isTouch = useMediaQuery('(pointer: coarse)');
  // IMP-34-FE01: версия «грязного» состояния — инкремент на каждую правку контента.
  // saveNow снимает версию до PUT и по завершении понимает, были ли правки во время
  // запроса: если да — сценарий снова «unsaved» (автосейв перезапустится), иначе «saved».
  const dirtyVersionRef = useRef(0);
  // IMP-34-BE03: updatedAt бота, на котором основаны правки (оптимистичная блокировка).
  // Уходит в PUT как baseUpdatedAt; сервер отвечает 409, если вкладка устарела.
  const baseUpdatedAtRef = useRef<string | null>(null);

  // Загрузка сценария. setState — только в асинхронных колбэках; синхронные сбросы
  // (кнопка «Повторить») делает retryLoad — так не нарушается react-hooks/set-state-in-effect
  const loadFlow = useCallback(() => {
    const seq = ++loadSeqRef.current;
    // На время загрузки запрещаем автосейв: при повторе после ошибки loadedRef
    // уже мог быть true от предыдущего успеха — сбрасываем, чтобы не затирать сценарий
    loadedRef.current = false;
    api<{ bot: BotDetail & { updatedAt?: string } }>(`/api/bots/${bot.id}`)
      .then(({ bot: b }) => {
        if (seq !== loadSeqRef.current) return;
        // IMP-34-BE03: базовая версия сценария — та, что реально загружена с сервера
        baseUpdatedAtRef.current = b.updatedAt ?? null;
        let flow: Flow = { nodes: [], edges: [] };
        try {
          flow = JSON.parse(b.flow) as Flow;
        } catch {
          flow = { nodes: [], edges: [] };
        }
        setName(b.name);
        setStatus(b.status);
        setNodes(
          flow.nodes.map((n) => ({
            id: n.id,
            type: 'flowCard' as const,
            position: n.position,
            data: { node: n },
          }))
        );
        setEdges(
          flow.edges.map((e) => ({
            id: e.id,
            source: e.source,
            target: e.target,
            sourceHandle: e.sourceHandle ?? undefined,
            targetHandle: e.targetHandle ?? undefined,
            type: 'flowEdge' as const,
            markerEnd: { type: MarkerType.ArrowClosed },
          }))
        );
        loadedRef.current = true;
        setLoading(false);
        setLoadError(null);
        requestAnimationFrame(() => requestAnimationFrame(() => fitView({ padding: 0.15 })));
      })
      .catch((err: unknown) => {
        // IMP-FE21-01: loadedRef остаётся false — автосейв пустого канваса не сработает
        if (seq !== loadSeqRef.current) return;
        const message = err instanceof Error ? err.message : 'Ошибка запроса';
        setLoadError(message);
        setLoading(false);
      });
  }, [bot.id, fitView, setEdges, setNodes]);

  useEffect(() => {
    loadFlow();
    return () => {
      // размонтирование (смена бота → remount) инвалидирует in-flight загрузку
      loadSeqRef.current++;
    };
  }, [loadFlow]);

  // IMP-FE21-01: «Повторить» — синхронный сброс состояния и новая попытка загрузки
  const retryLoad = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    loadFlow();
  }, [loadFlow]);

  // Подписи рёбер: текст кнопки-источника (узел «Кнопки») или «да»/«нет»
  // (условие) — видно, какая точка к какому ответу ведёт. Пересчитываются
  // при изменении узлов (переименовали кнопку — подпись на связи обновится);
  // подпись — производные данные, они не помечают сценарий «грязным» и
  // не сохраняются в JSON (buildFlow их отбрасывает).
  useEffect(() => {
    setEdges((eds) => {
      let changed = false;
      const next = eds.map((e) => {
        const src = nodes.find((n) => n.id === e.source);
        let label: string | undefined;
        if (src?.data.node.type === 'buttons' && e.sourceHandle) {
          label = src.data.node.data.buttons?.find((b) => b.id === e.sourceHandle)?.text;
        } else if (src?.data.node.type === 'condition') {
          label = e.sourceHandle === 'yes' ? 'да' : e.sourceHandle === 'no' ? 'нет' : undefined;
        }
        const cur = (e.data as { label?: string } | undefined)?.label;
        if ((cur ?? '') !== (label ?? '')) {
          changed = true;
          return { ...e, data: { ...(e.data as object), label } };
        }
        return e;
      });
      return changed ? next : eds;
    });
  }, [nodes, setEdges]);

  // Помечаем сценарий «грязным»: версия + статус (IMP-34-FE01)
  const markDirty = useCallback(() => {
    dirtyVersionRef.current++;
    setSaveState('unsaved');
  }, []);

  // IMP-FE21-03: восстановить nodes/edges из снапшота; выбор — на возвращённый блок
  const undoDelete = useCallback(() => {
    const snap = deleteSnapshotRef.current;
    if (!snap) return;
    deleteSnapshotRef.current = null;
    setNodes(snap.nodes);
    setEdges(snap.edges);
    markDirty();
    setSelectedId(snap.selectId);
  }, [markDirty, setEdges, setNodes]);

  const buildFlow = useCallback((): Flow => {
    return {
      nodes: nodes.map((n) => n.data.node),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
      })),
    };
  }, [nodes, edges]);

  // Немедленное сохранение сценария — используется и автосейвом, и Ctrl/Cmd+S (IMP-F19).
  // Возвращает успех — togglePublish (IMP-FE21-04) прерывает публикацию при сбое
  const saveNow = useCallback(async (): Promise<boolean> => {
    // IMP-FE21-01: сценарий не загружен (или загрузка упала) — сохранять пустой канвас нельзя
    if (loadError || !loadedRef.current) return false;
    const version = dirtyVersionRef.current;
    setSaveState('saving');
    try {
      const res = await api<{ bot?: { updatedAt?: string } }>(`/api/bots/${bot.id}`, {
        method: 'PUT',
        // IMP-34-BE03: baseUpdatedAt — версия, на которой основаны правки (409 при конфликте)
        body: JSON.stringify({
          flow: buildFlow(),
          ...(baseUpdatedAtRef.current ? { baseUpdatedAt: baseUpdatedAtRef.current } : {}),
        }),
      });
      if (res.bot?.updatedAt) baseUpdatedAtRef.current = res.bot.updatedAt;
      // IMP-34-FE01: правка во время запроса → версия ушла вперёд → остаёмся «unsaved»
      setSaveState(dirtyVersionRef.current === version ? 'saved' : 'unsaved');
      return true;
    } catch (err) {
      if ((err as { status?: number }).status === 409) {
        // IMP-34-BE03: сценарий изменён в другой вкладке — перезагружаем свежую версию.
        // Правки до конфликта считаются устаревшими (иначе автосейв сразу перезапишет
        // свежий сценарий), статус — «saved»: на канвасе теперь серверная версия.
        dirtyVersionRef.current++;
        setSaveState('saved');
        toast({
          title: 'Сценарий изменён в другой вкладке — загружаю свежую версию',
          variant: 'destructive',
        });
        loadFlow();
      } else {
        setSaveState('unsaved');
      }
      return false;
    }
  }, [buildFlow, bot.id, loadError, loadFlow, toast]);

  // Автосохранение сценария (debounce 900 мс, только когда есть несохранённые изменения)
  useEffect(() => {
    if (!loadedRef.current || saveState !== 'unsaved') return;
    const t = setTimeout(saveNow, 900);
    return () => clearTimeout(t);
  }, [saveState, nodes, edges, bot.id, saveNow]);

  // IMP-F19: Ctrl/Cmd+S — форс-сохранение сценария. e.code — для нелатинских раскладок (Ctrl+Ы)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.code === 'KeyS')) {
        e.preventDefault();
        if (saveState === 'unsaved') void saveNow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saveState, saveNow]);

  // IMP-F20: Esc закрывает инспектор, затем тест-чат; не мешаем полям ввода и Radix-диалогам
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      // Открыт Radix-диалог/шит/меню/селект — он закрывается сам
      if (document.querySelector('[role="dialog"], [data-radix-popper-content-wrapper]')) return;
      if (selectedId) {
        setSelectedId(null);
        e.preventDefault();
      } else if (testOpen) {
        setTestOpen(false);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, testOpen]);

  // IMP-F21: предупреждение при закрытии/перезагрузке вкладки с несохранёнными правками
  useEffect(() => {
    if (saveState === 'saved') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveState]);

  const addNode = useCallback(
    (type: FlowNodeType, position: XYPosition) => {
      // IMP-FE21-01: при ошибке загрузки добавление блокировано (палитры скрыты + страховка здесь)
      if (loadError || !loadedRef.current) return;
      const id = `n_${Math.random().toString(36).slice(2, 10)}`;
      const flowNode: FlowNode = { id, type, position, data: defaultDataFor(type) };
      markDirty();
      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        { id, type: 'flowCard' as const, position, data: { node: flowNode }, selected: true },
      ]);
      setSelectedId(id);
    },
    [loadError, markDirty, setNodes]
  );

  const addNodeCenter = useCallback(
    (type: FlowNodeType) => {
      const position = screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2.2,
      });
      addNode(type, { x: position.x - 120 + Math.random() * 80, y: position.y + Math.random() * 60 });
    },
    [addNode, screenToFlowPosition]
  );

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData('application/botstudio') as FlowNodeType;
      if (!type || !NODE_META[type]) return;
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addNode(type, position);
    },
    [addNode, screenToFlowPosition]
  );

  const onConnect = useCallback(
    (c: Connection) => {
      markDirty();
      setEdges((eds) => {
        const filtered = eds.filter(
          (e) =>
            !(
              e.source === c.source &&
              (e.sourceHandle ?? '') === (c.sourceHandle ?? '') &&
              e.target !== c.target
            )
        );
        const withoutSelfDup = filtered.filter(
          (e) => !(e.source === c.source && e.target === c.target && (e.sourceHandle ?? '') === (c.sourceHandle ?? ''))
        );
        return [
          ...withoutSelfDup,
          {
            ...c,
            id: `e_${Math.random().toString(36).slice(2, 10)}`,
            type: 'flowEdge' as const,
            markerEnd: { type: MarkerType.ArrowClosed },
          } as Edge,
        ];
      });
    },
    [markDirty, setEdges]
  );

  const isValidConnection = useCallback(
    (c: Edge | Connection) => {
      if (c.source === c.target) return false;
      const target = nodes.find((n) => n.id === c.target);
      return target?.data.node.type !== 'start';
    },
    [nodes]
  );

  const onNodeClick = (_: MouseEvent, node: FlowCardNode) => setSelectedId(node.id);

  const selectedNode: FlowNode | null = nodes.find((n) => n.id === selectedId)?.data.node ?? null;
  // 5-a: все узлы сценария как FlowNode[] — источник «Переменных сценария» для пикера/справочника
  const flowNodes = useMemo(() => nodes.map((n) => n.data.node), [nodes]);

  // 5-a: клик по переменной в Sheet-справочнике — копия шаблона в буфер
  const copyVariable = useCallback(async (name: string) => {
    const tpl = `{{${name}}}`;
    try {
      await navigator.clipboard.writeText(tpl);
      toast({ title: `Скопировано: ${tpl}` });
    } catch {
      toast({ title: `Переменная: ${tpl}`, description: 'Выделите и скопируйте вручную' });
    }
  }, []);

  const updateNode = useCallback(
    (nodeId: string, patch: Partial<FlowNodeData>) => {
      markDirty();
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, node: { ...n.data.node, data: { ...n.data.node.data, ...patch } } } }
            : n
        )
      );
    },
    [markDirty, setNodes]
  );

  // IMP-FE21-03: показ тоста с кнопкой «Отменить» над последним снапшотом удаления.
  // Хук тостов поддерживает action (ToastAction) и duration — Radix сам закроет через 5 с
  const announceDelete = useCallback(
    (snapshot: DeleteSnapshot) => {
      deleteSnapshotRef.current = snapshot; // новое удаление заменяет предыдущий снапшот
      toast({
        title: `Блок «${snapshot.label}» удалён`,
        description: 'Восстановить можно в течение 5 секунд',
        duration: 5000,
        action: (
          <ToastAction altText="Отменить удаление блока" onClick={() => undoDelete()}>
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            Отменить
          </ToastAction>
        ),
      });
    },
    [toast, undoDelete]
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return;
      // Снапшот ДО удаления: полные массивы — восстановление просто возвращает их обратно
      announceDelete({
        label: node.data.node.data.label || node.data.node.type,
        selectId: nodeId,
        nodes,
        edges,
      });
      markDirty();
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setSelectedId(null);
    },
    [announceDelete, edges, markDirty, nodes, setEdges, setNodes]
  );

  // Обёртки над изменениями React Flow — отмечают сценарий «грязным».
  // IMP-F23: позиция/размер/выделение не меняют содержимое сценария — функциональный сет
  // не даёт лишнего ре-рендера, когда состояние уже 'unsaved' (drag = десятки событий на
  // mousemove). Контентные изменения (add/remove/replace) сетятся напрямую, как раньше.
  // Autosave-таймер не затронут: он пересоздаётся по изменению самих nodes/edges.
  const handleNodesChange = useCallback(
    (changes: Parameters<typeof onNodesChange>[0]) => {
      // IMP-FE21-01: при ошибке загрузки правки (в т.ч. контентные) не помечают сценарий «грязным»
      if (loadedRef.current && !loadError && changes.length > 0) {
        const geometryOnly = changes.every(
          (c) => c.type === 'position' || c.type === 'dimensions' || c.type === 'select'
        );
        if (geometryOnly) {
          // IMP-34-FE01: геометрия/выделение не меняют сохраняемый контент — версию не
          // инкрементируем, только статус (без лишнего ре-рендера, если уже «unsaved»)
          setSaveState((prev) => (prev === 'unsaved' ? prev : 'unsaved'));
        } else {
          markDirty();
        }
      }
      // IMP-FE21-03: удаление клавишей Delete приходит как remove-изменения —
      // снапшот снимаем ДО применения, снапшот заменяет предыдущий
      if (loadedRef.current && changes.some((c) => c.type === 'remove')) {
        const removedIds = changes.filter((c) => c.type === 'remove').map((c) => c.id);
        const firstNode = nodes.find((n) => n.id === removedIds[0]);
        announceDelete({
          label:
            removedIds.length === 1 && firstNode
              ? firstNode.data.node.data.label || firstNode.data.node.type
              : `Блоков: ${removedIds.length}`,
          selectId: removedIds.length === 1 ? removedIds[0] : null,
          nodes,
          edges,
        });
      }
      onNodesChange(changes);
    },
    [announceDelete, edges, loadError, markDirty, nodes, onNodesChange]
  );
  const handleEdgesChange = useCallback(
    (changes: Parameters<typeof onEdgesChange>[0]) => {
      if (loadedRef.current && !loadError && changes.length > 0) {
        const selectionOnly = changes.every((c) => c.type === 'select');
        if (selectionOnly) {
          // IMP-34-FE01: выделение не меняет контент — версию не инкрементируем
          setSaveState((prev) => (prev === 'unsaved' ? prev : 'unsaved'));
        } else {
          markDirty();
        }
      }
      onEdgesChange(changes);
    },
    [loadError, markDirty, onEdgesChange]
  );

  const saveName = async () => {
    const n = name.trim();
    if (!n || n === bot.name) return;
    try {
      // IMP-34-BE03: любой PUT бота сдвигает updatedAt — обновляем базу, иначе следующий
      // автосейв сценария получит ложный 409
      const res = await api<{ bot?: { updatedAt?: string } }>(`/api/bots/${bot.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: n }),
      });
      if (res.bot?.updatedAt) baseUpdatedAtRef.current = res.bot.updatedAt;
      onRenamed(n, status);
      toast({ title: 'Название сохранено' });
    } catch {
      toast({ title: 'Не удалось сохранить название', variant: 'destructive' });
    }
  };

  const togglePublish = async (published: boolean) => {
    const next = published ? 'published' : 'draft';
    // IMP-FE21-04: перед публикацией дожидаемся сохранения сценария —
    // иначе каналы получат старую версию при только что внесённых правках
    if (saveState !== 'saved') {
      const ok = await saveNow();
      if (!ok) {
        toast({
          title: 'Сначала сохраните сценарий',
          description: 'Не удалось сохранить изменения — публикация прервана',
          variant: 'destructive',
        });
        return;
      }
    }
    setStatus(next);
    try {
      // IMP-34-BE03: как в saveName — обновляем базовый updatedAt после PUT статуса
      const res = await api<{ bot?: { updatedAt?: string } }>(`/api/bots/${bot.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: next }),
      });
      if (res.bot?.updatedAt) baseUpdatedAtRef.current = res.bot.updatedAt;
      onRenamed(name, next);
      toast({
        title: published ? '🚀 Бот опубликован' : 'Бот снят с публикации',
        description: published
          ? 'Он отвечает в подключённых каналах и демо-чате'
          : 'Каналы больше не отвечают, симулятор работает',
      });
    } catch {
      setStatus(published ? 'draft' : 'published');
      toast({ title: 'Ошибка публикации', variant: 'destructive' });
    }
  };

  // Шаблон сценария: замена целиком через POST /api/bots/[id]/template, затем
  // перезагрузка канваса (новая версия — CAS/кэш обновляются автоматически).
  const applyTemplate = useCallback(
    async (templateId: FlowTemplateId) => {
      setTplBusy(true);
      // Автосейв старого канваса блокируем: сценарий целиком придёт с сервера
      loadedRef.current = false;
      const prevSaveState = saveState;
      const prevVersion = dirtyVersionRef.current;
      dirtyVersionRef.current++; // несохранённые правки устарели — автосейв их не отправит
      setSaveState('saved');
      try {
        const res = await api<{ bot?: { updatedAt?: string } }>(`/api/bots/${bot.id}/template`, {
          method: 'POST',
          body: JSON.stringify({ templateId }),
        });
        if (res.bot?.updatedAt) baseUpdatedAtRef.current = res.bot.updatedAt;
        setTplOpen(false);
        setTplTarget(null);
        loadFlow();
        const tplName = FLOW_TEMPLATES.find((t) => t.id === templateId)?.name ?? 'Шаблон';
        toast({ title: 'Шаблон применён', description: `Сценарий заменён на «${tplName}» и сохранён.` });
      } catch {
        // Ошибка: канвас остаётся как был — восстанавливаем правки и автосейв
        loadedRef.current = true;
        dirtyVersionRef.current++;
        setSaveState(prevSaveState);
        toast({ title: 'Не удалось применить шаблон', variant: 'destructive' });
      } finally {
        setTplBusy(false);
      }
    },
    [bot.id, loadFlow, saveState, toast]
  );

  const saveIndicator = (
    // IMP-33-05a: live-регион — смена статуса автосохранения («Сохранено»/«Сохранение…»/«Есть
    // изменения») анонсируется скринридером; role="status" имплицирует polite, продублирован явно
    <div role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {saveState === 'saved' && (
        <>
          <Save aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> Сохранено
        </>
      )}
      {saveState === 'saving' && (
        <>
          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> Сохранение…
        </>
      )}
      {saveState === 'unsaved' && (
        <>
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" /> Есть изменения
        </>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Хедер редактора */}
      {/* IMP-28-FEB: хедер — плотное стекло glass-strong вместо bg-background */}
      <div className="flex flex-wrap items-center gap-2 glass-strong border-b px-3 py-2">
        {/* Группа: навигация и имя бота */}
        <div className="flex min-w-0 items-center gap-1">
          {/* IMP-34-D17: размер icon-кнопки задаёт примитив (44px <sm, 36px ≥sm) */}
          <Button variant="ghost" size="icon" className="shrink-0" onClick={onBack} aria-label="Назад к дашборду">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label="Название бота"
            className="h-9 w-28 min-w-0 border-transparent bg-transparent font-semibold shadow-none hover:border-input sm:w-56"
          />
          <Badge variant={status === 'published' ? 'default' : 'secondary'} className="shrink-0">
            {status === 'published' ? 'Опубликован' : 'Черновик'}
          </Badge>
        </div>

        {/* Группа: статус сохранения */}
        <div className="hidden items-center border-l pl-2 sm:flex">
          {saveIndicator}
          {/* IMP-34-D14: типографический пол 12px для подсказок */}
          <span
            className="ml-2 hidden text-xs text-muted-foreground sm:inline"
            title="Сохранить сценарий: Ctrl+S (⌘S)"
          >
            Ctrl+S — сохранить
          </span>
        </div>

        {/* Группа: публикация и тест */}
        <div className="ml-auto flex items-center gap-2 border-l pl-2">
          <div className="flex items-center gap-2">
            <Switch
              id="publish"
              checked={status === 'published'}
              onCheckedChange={togglePublish}
              aria-label="Опубликовать бота"
            />
            <Label htmlFor="publish" className="hidden text-xs text-muted-foreground sm:block">
              {status === 'published' ? 'Опубликован' : 'Черновик'}
            </Label>
          </div>
          {/* 5-a: справочник переменных сценария и системных */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setVarsOpen(true)}
            aria-label="Справочник переменных"
          >
            <Braces className="h-4 w-4" aria-hidden />
            Переменные
          </Button>
          {/* Шаблоны: применить готовый сценарий к этому боту («использовать и сохранить») */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTplOpen(true)}
            aria-label="Шаблоны сценариев"
          >
            <LayoutTemplate className="h-4 w-4" aria-hidden />
            Шаблоны
          </Button>
          <Button
            size="sm"
            variant={testOpen ? 'default' : 'outline'}
            onClick={() => setTestOpen((v) => !v)}
            aria-pressed={testOpen}
          >
            <MessageSquareText className="h-4 w-4" />
            Тест
          </Button>
        </div>
      </div>

      {/* Мобильная палитра — скрыта при ошибке загрузки (IMP-FE21-01: нельзя добавлять блоки) */}
      {!loadError && <NodePaletteStrip onAdd={addNodeCenter} />}

      {/* Рабочая область */}
      <div className="relative flex min-h-0 flex-1">
        {/* Палитра (десктоп) — при ошибке загрузки скрываем полностью */}
        {isDesktop && !loadError && (
          /* IMP-28-FEB: колонка палитры — полупрозрачное стекло вместо bg-muted/30 */
          /* IMP-34-D13: колонка шире (240/256px) — описания блоков в две строки */
          <div className="w-60 shrink-0 glass xl:w-64">
            {loading ? <PaletteSkeleton /> : <NodePalette onAdd={addNodeCenter} className="h-full" />}
          </div>
        )}

        {/* Канвас */}
        <div className="relative min-w-0 flex-1">
          {loadError ? (
            <LoadErrorCard message={loadError} onRetry={retryLoad} onBack={onBack} />
          ) : loading ? (
            <CanvasSkeleton />
          ) : (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={onConnect}
              onDrop={onDrop}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }}
              nodeTypes={flowNodeTypes}
              edgeTypes={flowEdgeTypes}
              onNodeClick={onNodeClick}
              onPaneClick={() => setSelectedId(null)}
              nodesDraggable={!isTouch}
              // порог drag: микросвайп не должен дёргать карточку (актуально на мобиле)
              nodeDragThreshold={8}
              isValidConnection={isValidConnection}
              deleteKeyCode={['Delete', 'Backspace']}
              snapToGrid
              snapGrid={[16, 16]}
              fitView
              minZoom={0.2}
              maxZoom={1.5}
              proOptions={{ hideAttribution: false }}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} className="bg-emerald-50/40 dark:bg-emerald-500/5" />
              <Controls showInteractive={false} />
              <MiniMap
                pannable
                zoomable
                className="!hidden md:!block"
                nodeColor={(n) => NODE_COLOR_MAP[(n as FlowCardNode).data.node.type] ?? DEFAULT_NODE_COLOR}
              />
            </ReactFlow>
          )}
          {nodes.length === 0 && !loading && !loadError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              {/* IMP-28-FEB: пустое состояние — утилита glass вместо bg-card/95 + backdrop-blur */}
              <div className="glass rounded-xl px-6 py-4 text-center text-sm text-muted-foreground">
                <Sparkles aria-hidden="true" className="mx-auto mb-2 h-5 w-5 text-primary" />
                Перетащите блок из палитры
                <br />
                или кликните по нему, чтобы добавить
              </div>
            </div>
          )}
        </div>

        {/* Инспектор (широкие экраны) */}
        {/* P2-1 w28: обёртка получила фон glass — корень инспектора прозрачен, канвас просвечивал */}
        {isWide && selectedNode && (
          // IMP-34-D11: инспектор от lg, ширина растёт на xl (как у тест-чата);
          // flex-колонка — инспектор (flex-1) заполняет высоту колонки
          <div className="glass flex w-80 shrink-0 flex-col border-l xl:w-96">
            <NodeInspector
              node={selectedNode}
              flowNodes={flowNodes}
              onChange={(patch) => updateNode(selectedNode.id, patch)}
              onDelete={() => deleteNode(selectedNode.id)}
              onClose={() => setSelectedId(null)}
            />
          </div>
        )}

        {/* Тест-чат (десктоп) */}
        {isDesktop && testOpen && (
          <div className="glass w-80 shrink-0 border-l xl:w-96">
            <TestChat botId={bot.id} onClose={() => setTestOpen(false)} onOpenInbox={onOpenInbox} />
          </div>
        )}
      </div>

      {/* Инспектор (мобильные/узкие) */}
      <Sheet open={!isWide && !!selectedNode} onOpenChange={(o) => !o && setSelectedId(null)}>
        {/* IMP-34-D11: safe-area снизу; штатный «X» шита скрыт — у инспектора своя кнопка закрытия */}
        <SheetContent
          side="bottom"
          className="h-[75dvh] p-0 pb-[env(safe-area-inset-bottom)] [&>[data-slot=sheet-close]]:hidden"
        >
          <VisuallyHidden>
            <SheetTitle>Свойства блока</SheetTitle>
            <SheetDescription>Редактирование параметров выбранного блока сценария</SheetDescription>
          </VisuallyHidden>
          {selectedNode && (
            <NodeInspector
              node={selectedNode}
              flowNodes={flowNodes}
              onChange={(patch) => updateNode(selectedNode.id, patch)}
              onDelete={() => deleteNode(selectedNode.id)}
              onClose={() => setSelectedId(null)}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* 5-a: Sheet-справочник переменных (кнопка «Переменные» в шапке) */}
      <Sheet open={varsOpen} onOpenChange={setVarsOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b pr-12">
            <SheetTitle className="flex items-center gap-2 text-base">
              <Braces className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              Переменные
            </SheetTitle>
            <SheetDescription className="text-xs leading-relaxed">
              Вставляйте {'{{переменную}}'} в любые тексты — движок подставит значение при
              выполнении сценария. Нажмите на переменную, чтобы скопировать её.
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <VariableCatalog flowNodes={flowNodes} onPick={(name) => void copyVariable(name)} />
            <div className="rounded-xl border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">Примеры</p>
              <p className="mt-1">
                «Здравствуйте, {'{{client.name}}'}! Ваша заявка №{'{{order.number}}'} принята.»
              </p>
              <p className="mt-1">«Ответственный по задаче: {'{{task.responsible}}'}.»</p>
              <p className="mt-1">
                Ответ на вопрос сохраняется в переменную блока «Вопрос» — например, {'{{имя}}'}.
              </p>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Шаблоны сценариев: выбор готового конструктора для этого бота */}
      <Dialog open={tplOpen} onOpenChange={(o) => !tplBusy && setTplOpen(o)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LayoutTemplate className="h-4 w-4 text-primary" aria-hidden />
              Шаблоны сценариев
            </DialogTitle>
            <DialogDescription>
              Готовый конструктор заменит текущий сценарий бота и сразу сохранится. Данные
              клиентов, диалоги и заявки останутся на месте.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {FLOW_TEMPLATES.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={tplBusy}
                  onClick={() => setTplTarget(t.id)}
                  className="flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug">{t.name}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                      {t.description}
                    </span>
                  </span>
                  <span className="mt-1 shrink-0 text-xs font-medium text-primary">Использовать</span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Подтверждение замены сценария шаблоном */}
      <AlertDialog open={!!tplTarget} onOpenChange={(o) => !o && !tplBusy && setTplTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Использовать «{FLOW_TEMPLATES.find((t) => t.id === tplTarget)?.name ?? 'шаблон'}»?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Текущий сценарий бота будет заменён и сразу сохранён. Восстановить прежний
              вариант после замены нельзя — верните правки вручную в конструкторе.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={tplBusy}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              disabled={tplBusy}
              onClick={(e) => {
                // Radix закрывает диалог по умолчанию — держим открытым на время запроса
                e.preventDefault();
                if (tplTarget) void applyTemplate(tplTarget);
              }}
            >
              {tplBusy && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
              Использовать и сохранить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Тест-чат (мобильные) */}
      <Sheet open={!isDesktop && testOpen} onOpenChange={setTestOpen}>
        <SheetContent
          side="right"
          className={cn('w-full p-0 sm:max-w-sm', "[&>[data-slot=sheet-close]]:hidden")}
        >
          <VisuallyHidden>
            <SheetTitle>Тестовый чат</SheetTitle>
            <SheetDescription>Проверка сценария бота в режиме реального диалога</SheetDescription>
          </VisuallyHidden>
          <TestChat botId={bot.id} onClose={() => setTestOpen(false)} onOpenInbox={onOpenInbox} />
        </SheetContent>
      </Sheet>

      {/* Сохранение на мобильных */}
      {/* IMP-28-FEB: мобильный статус-бар — стеклянная полоса */}
      <div className="glass-strong border-t px-3 py-1.5 text-center sm:hidden">
        {saveIndicator}
      </div>
    </div>
  );
}

// IMP-34-MEMO: memo на экспорте — ререндер родителя (app-root) с теми же props
// не пересчитывает EditorInner и React Flow
const EditorView = memo(function EditorView(props: Parameters<typeof EditorInner>[0]) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  );
});

export default EditorView;
