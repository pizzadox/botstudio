'use client';

// IMP-23-TAB-04: вкладка «Реестр КП» — контейнерные площадки из интеграции MyTKO.
// Таблица на md+, карточки на мобильном; поиск с debounce 300 мс, фильтр по городу,
// CTA загрузки реестра (POST mytko {action:'sync-areas'}).
// IMP-26-08: у каждой КП кнопка «Показать на карте» — dispatch 'bstudio:kp-focus'
// {detail:{area}} с ПОЛНЫМ AreaItem (приёмную часть делает FE1: app-root →
// setView('orders') → карта летит к КП и открывает KpDialog — здесь знать не надо).
// IMP-26-09: merge-пагинация «Показать ещё» (take=100, дедуп по lkCode, кап отрисовки 500)
// вместо постраничных «Назад/Вперёд».
// IMP-26-10: AbortController-гигиена load() — stale-ответы быстрого поиска отменяются.
// IMP-27-03: серверная сортировка кликами по заголовкам (sort/dir в query, aria-sort,
// эхо применённой сортировки из меты ответа); адрес в таблице — truncate.
// IMP-27-04: кнопка «CSV» — экспорт реестра с фильтрами (raw fetch + blob, тосты
// X-Truncated 12000 / 429 rate-limit).

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  MapPinned,
  RotateCcw,
  Search,
  SearchCheck,
  WifiOff,
} from 'lucide-react';
import { api, getAuthToken } from '@/lib/client-api';
import type { AreaItem, AreasResponse } from '@/lib/studio-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { SERVICE_CITIES } from '@/lib/cities';

// IMP-26-09: merge-догрузка по 100 за запрос (API: DEFAULT_TAKE 50, MAX_TAKE 500)
const PAGE_TAKE = 100;
// IMP-26-09: кап отрисовки — накопленное свыше не рендерим, показываем честную подпись
const RENDER_CAP = 500;
const ALL_CITIES = '__all__';

// IMP-27-03: серверная сортировка реестра — белые списки 27-BE2; невалидные значения
// бэк молча заменяет дефолтом (address/asc), фронт шлёт только валидные.
// IMP-32-05: ключ 'updatedAt' (дата синка строки) — бэкенд 32-B1 принимает sort=updatedAt
// и эхоит его честно; union объявлен локально (SortKey здесь и был локальным типом).
type SortKey = 'address' | 'lkCode' | 'updatedAt';
type SortDir = 'asc' | 'desc';

/** Метаданные реестра из AreasResponse (items накапливаются отдельным state) */
type AreasMeta = Pick<AreasResponse, 'areasSyncedAt' | 'areasCount'>;

/** IMP-27-03: list-ответ эхирует применённую сортировку (контракт 27-BE2); старые
 *  ответы/кэш полей могут не иметь — читаем с fallback 'address'/'asc' */
type AreasListData = AreasResponse & { sort?: string; dir?: string };

/** Ссылка на площадку в OpenStreetMap (только при наличии координат) */
function osmUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** IMP-32-05: дата синка строки КП («Обновлено») через fmtDateTime (ru-RU);
 *  null/пустая/невалидная дата → null (ячейка показывает «—») */
function fmtUpdatedAt(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (Number.isNaN(new Date(iso).getTime())) return null;
  return fmtDateTime(iso);
}

/** Координаты текстом: «58.52260, 31.27000» */
function fmtCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function CoordsCell({ area }: { area: AreaItem }) {
  if (area.lat == null || area.lng == null) {
    return (
      <Badge variant="outline" className="h-5 px-1.5 text-[10px] text-muted-foreground">
        нет координат
      </Badge>
    );
  }
  return (
    <span className="tabular-nums text-xs text-muted-foreground">
      {fmtCoords(area.lat, area.lng)}
    </span>
  );
}

/** Иконка-ссылка на OSM; на мобиле — касаемая (44px) */
function OsmLink({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  return (
    <a
      href={osmUrl(lat, lng)}
      target="_blank"
      rel="noreferrer"
      aria-label={`Площадка «${label}» на карте OpenStreetMap`}
      title="Открыть в OpenStreetMap"
      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8"
    >
      <ExternalLink className="h-4 w-4" aria-hidden />
    </a>
  );
}

// IMP-26-08: диспетч события «показать КП на карте заявок». Контракт волны 26:
// приёмник (FE1, app-root) слушает 'bstudio:kp-focus', переключает view на заявки,
// летит к точке и открывает KpDialog. Отправляем ПОЛНЫЙ AreaItem из реестра.
function dispatchKpFocus(area: AreaItem): void {
  window.dispatchEvent(new CustomEvent('bstudio:kp-focus', { detail: { area } }));
}

/** IMP-26-08: кнопка «Показать на карте» рядом с OsmLink; без координат — disabled */
function KpFocusButton({ area }: { area: AreaItem }) {
  const hasCoords = area.lat != null && area.lng != null;
  return (
    <button
      type="button"
      onClick={() => dispatchKpFocus(area)}
      disabled={!hasCoords}
      aria-disabled={!hasCoords}
      aria-label={`Показать КП ${area.lkCode} на карте заявок`}
      title={hasCoords ? 'Показать на карте заявок' : 'Нет координат — покажите по ссылке OSM'}
      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-teal-700 transition-colors hover:bg-teal-500/10 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:text-teal-400 dark:hover:bg-teal-500/15 dark:hover:text-teal-300 md:h-8 md:w-8"
    >
      <MapPin className="h-4 w-4" aria-hidden />
    </button>
  );
}

/** IMP-27-03: сортируемый заголовок таблицы (md+) — кнопка во всю ячейку th
 *  (отрицательные поля компенсируют px-4/py-2.5, тач ≥44px без раздувания строки),
 *  aria-sort на активной th; иконка: неактивно ArrowUpDown / asc ArrowUp / desc ArrowDown */
function SortableTh({
  label,
  active,
  dir,
  onSort,
  title,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onSort: () => void;
  /** IMP-32-05: замена тултипа по умолчанию — семантика данных колонки
   *  (для «Обновлено»: дата = момент синхронизации, не правка юзера) */
  title?: string;
}) {
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  const hint = dir === 'asc' ? 'по возрастанию' : 'по убыванию';
  // MIN-1 (27-REV): aria-label активной колонки описывает ДЕЙСТВИЕ после клика (toggle dir),
  // а не текущее состояние — скринридер-пользователь может предсказать результат
  const nextHint = active ? (dir === 'asc' ? 'по убыванию' : 'по возрастанию') : 'по возрастанию';
  return (
    <th
      scope="col"
      className="px-4 py-2.5 font-medium"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <button
        type="button"
        onClick={onSort}
        aria-label={active ? `Отсортировано по «${label}» ${hint}, нажмите для сортировки ${nextHint}` : `Сортировать по «${label}» — ${nextHint}`}
        title={title ?? `Сортировать: ${label} (${hint})`}
        className={`-mx-4 -my-2.5 flex h-11 items-center gap-1 px-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
          active ? 'text-foreground' : 'hover:text-foreground'
        }`}
      >
        {label}
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </button>
    </th>
  );
}

/** Пустое состояние (иконка + заголовок + пояснение) */
function EmptyState({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: typeof MapPinned;
  title: string;
  hint: string;
  children?: React.ReactNode;
}) {
  return (
    // IMP-28-FEC: EmptyState — glass-CTA (симметрично inbox-view), кнопка-CTA внутри на стекле
    <div className="glass m-3 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-2xl p-8 text-center sm:m-4">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20 dark:ring-primary/30">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <div className="max-w-[320px]">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * IMP-33-10: десктоп-ветка реестра (md+) вынесена в компонент — при известном
 * isDesktop рендерится только активная ветка, и скрытая больше не создаёт
 * элементы строк (map по visibleAreas выполняется один раз за рендер вместо двух).
 * className задаёт родитель: в null-режиме (SSR/первый кадр, обе ветки в DOM) —
 * прежняя CSS-разводка «hidden md:block», в эксклюзивном — без неё (флаг
 * matchMedia — единственный источник правды; иначе rem-брейкпоинт Tailwind
 * мог бы разойтись с 768px и оставить список пустым).
 */
function AreasTable({
  className,
  visibleAreas,
  sortKey,
  sortDir,
  onSortChange,
}: {
  className: string;
  visibleAreas: AreaItem[];
  sortKey: SortKey;
  sortDir: SortDir;
  onSortChange: (key: SortKey) => void;
}) {
  return (
    // IMP-28-FEC: таблица — стеклянная панель (glass даёт кромку вместо border);
    // IMP-33-08: единичная поверхность — не тронута
    <div className={className}>
      <table className="w-full text-sm">
        <caption className="sr-only">
          Контейнерные площадки MyTKO: код, адрес, координаты, обновлено
        </caption>
        <thead>
          {/* IMP-28-FEC: шапка таблицы — полупрозрачный зелёный tint */}
          <tr className="border-b bg-primary/10 text-left text-[11px] uppercase tracking-wide text-muted-foreground dark:bg-primary/15">
            {/* IMP-27-03/IMP-32-05: сортировка серверная — lkCode, address, updatedAt */}
            <SortableTh
              label="Код КП"
              active={sortKey === 'lkCode'}
              dir={sortDir}
              onSort={() => onSortChange('lkCode')}
            />
            <SortableTh
              label="Адрес"
              active={sortKey === 'address'}
              dir={sortDir}
              onSort={() => onSortChange('address')}
            />
            <th scope="col" className="px-4 py-2.5 font-medium">
              Координаты
            </th>
            {/* IMP-32-05: «Обновлено» — дата последнего подтверждения строки в
                реестре MyTKO; title объясняет: это момент синхронизации */}
            <SortableTh
              label="Обновлено"
              active={sortKey === 'updatedAt'}
              dir={sortDir}
              onSort={() => onSortChange('updatedAt')}
              title="Дата последнего подтверждения в реестре MyTKO (обновляется при синхронизации)"
            />
            <th scope="col" className="w-[84px] px-2 py-2.5">
              <span className="sr-only">Показать на карте и ссылка OSM</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {visibleAreas.map((a) => (
            // IMP-28-FEC: строка — hover green-tint (в паре с table.tsx)
            <tr key={a.lkCode} className="transition-colors hover:bg-primary/5 dark:hover:bg-primary/10">
              <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs font-semibold">
                {a.lkCode}
              </td>
              <td className="px-4 py-2.5">
                {/* IMP-27-03: длинные адреса не растягивают таблицу — truncate + title */}
                <div className="max-w-[420px] truncate" title={a.address ?? undefined}>
                  {a.address ?? <span className="text-muted-foreground">—</span>}
                </div>
              </td>
              <td className="px-4 py-2.5">
                <CoordsCell area={a} />
              </td>
              {/* IMP-32-05: дата синка строки (null/невалидная — «—») */}
              <td className="whitespace-nowrap px-4 py-2.5 text-sm">
                {fmtUpdatedAt(a.updatedAt) ?? (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className="px-2 py-2.5 text-right">
                {/* IMP-26-08: фокус на карте заявок (без координат — disabled) + OSM */}
                <div className="flex items-center justify-end gap-0.5">
                  <KpFocusButton area={a} />
                  {a.lat != null && a.lng != null && (
                    <OsmLink lat={a.lat} lng={a.lng} label={a.address ?? a.lkCode} />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * IMP-33-10: мобильная ветка реестра (<md) — аналогично AreasTable (см. комментарий там).
 * IMP-33-08: карточка — blur-фри полупрозрачность (border bg-card/85 dark:bg-card/90,
 * прецедент IMP-28-FEB): стеклянных карточек до RENDER_CAP=500 на телефоне больше нет.
 */
function AreasCards({
  className,
  visibleAreas,
}: {
  className: string;
  visibleAreas: AreaItem[];
}) {
  return (
    <div className={className}>
      {visibleAreas.map((a) => (
        <article key={a.lkCode} className="border bg-card/85 dark:bg-card/90 rounded-2xl p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold">{a.lkCode}</span>
            {/* IMP-26-08: фокус на карте заявок (без координат — disabled) + OSM */}
            <div className="flex items-center gap-0.5">
              <KpFocusButton area={a} />
              {a.lat != null && a.lng != null && (
                <OsmLink lat={a.lat} lng={a.lng} label={a.address ?? a.lkCode} />
              )}
            </div>
          </div>
          <p className="mt-1 text-sm leading-snug">
            {a.address ?? <span className="text-muted-foreground">Адрес не указан</span>}
          </p>
          <div className="mt-1.5">
            <CoordsCell area={a} />
          </div>
          {/* IMP-32-05: дата синка строки (null/невалидная — «—») */}
          <p className="mt-1.5 text-xs text-muted-foreground">
            Обновлено: {fmtUpdatedAt(a.updatedAt) ?? '—'}
          </p>
        </article>
      ))}
    </div>
  );
}

export default function AreasView({
  botId,
  onBack,
}: {
  botId: string;
  onBack: () => void;
}) {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [city, setCity] = useState(ALL_CITIES);
  const [page, setPage] = useState(1);
  // IMP-27-03: серверная сортировка реестра — дефолт «адрес по возрастанию» (как было)
  const [sortKey, setSortKey] = useState<SortKey>('address');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  // IMP-26-09: накопление вместо replace — страница 1 замещает список (смена фильтров/синк),
  // «Показать ещё» аппендит следующую страницу с дедупом по lkCode
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [total, setTotal] = useState(0); // IMP-26-09: честный total из ответа API (data.total)
  const [meta, setMeta] = useState<AreasMeta | null>(null); // areasSyncedAt/areasCount из ответа
  const [loading, setLoading] = useState(true);
  // IMP-26-10: актуальный AbortController для load() — паттерн kpAbortRef в orders-view:439-443
  const areaAbortRef = useRef<AbortController | null>(null);
  // IMP-26-09: синхронный гвард от double-click «Показать ещё» — без него два клика до
  // перерендера дают page+2 (пропуск целой страницы из 100 КП — дедуп их не вернёт)
  const loadingMoreRef = useRef(false);
  const [error, setError] = useState(false);
  // IMP-23-REV-6 (reviewer NIT-2): индикатор фоновой подгрузки (смена страницы/поиска)
  const [fetching, setFetching] = useState(false);
  // Синк реестра занимает ~минуту — busy-состояние с прогресс-текстом
  const [syncing, setSyncing] = useState(false);
  // IMP-27-04: выгрузка CSV реестра в процессе (кнопка «CSV» в шапке)
  const [exporting, setExporting] = useState(false);
  // IMP-26-09: триггер принудительной перезагрузки (после синка) — стр. 1, replace
  const [reloadKey, setReloadKey] = useState(0);

  // IMP-33-10: активная ветка списка — десктоп-таблица XOR мобильные карточки.
  // null = SSR и первый клиентский кадр: рендерим ОБЕ ветки как раньше (CSS hidden/md:block
  // разводит) — без регрессии и hydration-mismatch; после монтирования matchMedia('(min-width:768px)')
  // задаёт активную, listener отслеживает переходы (cleanup снимает listener).
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    setIsDesktop(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Debounce 300 мс: query → appliedQ; новый поиск всегда сбрасывает страницу
  useEffect(() => {
    const t = setTimeout(() => {
      setAppliedQ(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const onCityChange = (v: string) => {
    setCity(v);
    setPage(1);
  };

  // IMP-27-03: клик по заголовку — тот же ключ → toggle направления, новый → key + asc;
  // setPage(1) даёт replace-перезагрузку (эффект [load, page] перезапустится сам,
  // «Показать ещё» продолжит ту же сортировку — тайбрейк byLk на бэке детерминирован)
  const onSortChange = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const load = useCallback(
    async (targetPage: number) => {
      // IMP-26-10: предыдущий запрос отменяем — быстрая печать поиска больше не даёт гонок
      areaAbortRef.current?.abort();
      const ac = new AbortController();
      areaAbortRef.current = ac;
      setFetching(true);
      try {
        const params = new URLSearchParams();
        params.set('page', String(targetPage));
        params.set('take', String(PAGE_TAKE));
        if (appliedQ) params.set('q', appliedQ);
        if (city !== ALL_CITIES) params.set('city', city);
        // IMP-27-03: серверная сортировка реестра (контракт 27-BE2)
        params.set('sort', sortKey);
        params.set('dir', sortDir);
        const d = await api<AreasListData>(`/api/bots/${botId}/mytko/areas?${params.toString()}`, {
          signal: ac.signal,
        });
        if (ac.signal.aborted) return;
        // IMP-26-09: стр. 1 — replace (смена фильтров/синк), далее merge-догрузка
        // с дедупом по lkCode (Set) — реестр мог измениться между страницами
        setAreas((prev) => {
          if (targetPage <= 1) return d.items ?? [];
          const seen = new Set(prev.map((a) => a.lkCode));
          const fresh = (d.items ?? []).filter((a) => !seen.has(a.lkCode));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
        setTotal(d.total ?? d.items?.length ?? 0); // честный total из ответа API
        setMeta({ areasSyncedAt: d.areasSyncedAt, areasCount: d.areasCount });
        // IMP-27-03: эхо применённой бэком сортировки; обычно совпадает с отправленным →
        // setState без ререндера. IMP-32-05: 'updatedAt' принимаем тоже (раньше неизвестное
        // эхо схлопывалось в 'address' — сортировка сама откатилась бы за 1 fetch);
        // неизвестные ключи/направления — fallback 'address'/'asc' (старые ответы без полей)
        setSortKey(d.sort === 'lkCode' || d.sort === 'updatedAt' ? d.sort : 'address');
        setSortDir(d.dir === 'desc' ? 'desc' : 'asc');
        setError(false);
      } catch {
        // IMP-26-10: отмена (AbortError) — не ошибка, error-state не показываем
        if (ac.signal.aborted) return;
        setError(true);
      } finally {
        // IMP-26-10: индикаторы сбрасывает только АКТУАЛЬНАЯ загрузка (см. kpAbortRef)
        if (areaAbortRef.current === ac) {
          setLoading(false);
          setFetching(false);
          loadingMoreRef.current = false; // IMP-26-09: страница загружена — можно просить следующую
        }
      }
    },
    [botId, appliedQ, city, sortKey, sortDir]
  );

  useEffect(() => {
    void load(page);
    // IMP-26-10: unmount/смена зависимостей — отменяем висящий запрос
    return () => {
      areaAbortRef.current?.abort();
      areaAbortRef.current = null;
    };
  }, [load, page, reloadKey]);

  /** CTA «Загрузить реестр» / «Обновить реестр»: POST mytko {action:'sync-areas'}
   *  (как syncAreas в MytkoCard — без подтверждения реавторизации). */
  const syncAreas = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const d = await api<{ ok: boolean; count?: number; error?: string }>(`/api/bots/${botId}/mytko`, {
        method: 'POST',
        body: JSON.stringify({ action: 'sync-areas' }),
      });
      if (d.ok) {
        toast({
          title: `Реестр КП загружен: ${d.count ?? 0} площадок`,
          description: 'Площадки из MyTKO теперь доступны здесь и в сверке заявок',
        });
        // IMP-26-09: после синка — сброс на первую страницу и replace-перезагрузка
        // (reloadKey гарантирует перезапуск даже если page уже был 1)
        setPage(1);
        setReloadKey((k) => k + 1);
      } else {
        toast({ title: `Ошибка: ${d.error ?? 'unknown'}`, variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Не удалось загрузить реестр КП', variant: 'destructive' });
    } finally {
      setSyncing(false);
    }
  };

  // IMP-27-04: экспорт реестра КП в CSV — raw fetch с ручным Authorization (эталон
  // orders-view exportCsv): api() неприменим — делает res.json(), прячет headers/blob.
  const exportAreasCsv = useCallback(async () => {
    setExporting(true);
    try {
      // экспорт уважает активные фильтры поиска и города
      const params = new URLSearchParams();
      if (appliedQ) params.set('q', appliedQ);
      if (city !== ALL_CITIES) params.set('city', city);
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/bots/${botId}/mytko/areas/export?${params.toString()}`, {
        headers,
      });
      if (!res.ok) {
        // rate-limit экспорта (5/мин) → 429 JSON; понятный тост вместо generic
        if (res.status === 429) {
          toast({ title: 'Слишком много выгрузок — подождите минуту', variant: 'destructive' });
          return; // finally снимет exporting
        }
        throw new Error(`export areas ${res.status}`);
      }
      // same-origin — заголовок доступен; '1' = отфильтрованный реестр больше капа 12000
      const truncated = res.headers.get('X-Truncated') === '1';
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kp-registry-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (truncated)
        toast({
          title: 'Выгружены первые 12000 площадок — сужьте поиск',
          variant: 'destructive',
        });
      else toast({ title: 'CSV реестра выгружен' });
    } catch {
      toast({ title: 'Не удалось выгрузить CSV реестра', variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  }, [botId, appliedQ, city, toast]); // повтор клика защищает disabled={exporting || syncing}

  // IMP-26-09: кап отрисовки — накопленное свыше RENDER_CAP не рендерим (честная подпись над списком)
  const overCap = areas.length > RENDER_CAP;
  const visibleAreas = overCap ? areas.slice(0, RENDER_CAP) : areas;
  const registryEmpty = meta != null && meta.areasSyncedAt === null && meta.areasCount === 0;
  const isFiltered = appliedQ !== '' || city !== ALL_CITIES;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Шапка */}
      {/* IMP-28-FEC: хедер view — стеклянная полоса (glass-strong); статистика/фильтры ниже — прозрачные */}
      <div className="flex items-center gap-2 border-b glass-strong px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 sm:h-9 sm:w-9"
          onClick={onBack}
          aria-label="Назад"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight sm:text-2xl">
            <MapPinned className="h-5 w-5 shrink-0 text-primary sm:h-6 sm:w-6" aria-hidden />
            Реестр КП
          </h1>
          <p className="truncate text-xs text-muted-foreground sm:text-sm">
            Контейнерные площадки MyTKO
          </p>
        </div>
        {meta != null && meta.areasSyncedAt !== null && (
          <>
            {/* IMP-27-04: экспорт CSV реестра — перед «Обновить», уважает фильтры q/city */}
            <Button
              variant="outline"
              className="min-h-11 shrink-0 sm:min-h-9"
              onClick={() => void exportAreasCsv()}
              disabled={exporting || syncing}
              aria-label="Экспорт реестра КП в CSV"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Download className="h-4 w-4" aria-hidden />
              )}
              <span className="hidden sm:inline">CSV</span>
            </Button>
            {/* MIN-2 (27-REV): симметрия с кнопкой CSV — во время экспорта синк недоступен */}
            <Button
              variant="outline"
              className="min-h-11 shrink-0 sm:min-h-9"
              onClick={() => void syncAreas()}
              disabled={exporting || syncing}
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <RotateCcw className="h-4 w-4" aria-hidden />
              )}
              <span className="hidden sm:inline">Обновить реестр</span>
              <span className="sm:hidden">Обновить</span>
            </Button>
          </>
        )}
      </div>

      {/* Шапка-статистика */}
      {/* IMP-28-FEC: полоса статистики прозрачная поверх общего градиента */}
      <div className="border-b px-3 py-2.5 sm:px-4">
        {loading && meta == null ? (
          <div className="flex gap-2" aria-hidden>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-6 w-28" />
          </div>
        ) : meta != null ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground sm:text-[13px]">
            <span>
              Площадок в реестре:{' '}
              <span className="font-semibold text-foreground tabular-nums">{meta.areasCount}</span>
            </span>
            {meta.areasSyncedAt !== null ? (
              <span className="tabular-nums" title="Когда реестр загружался из MyTKO">
                Обновлён: {fmtDateTime(meta.areasSyncedAt)}
              </span>
            ) : (
              <Badge
                variant="outline"
                className="h-5 border-amber-200 bg-amber-50 px-1.5 text-[10px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
              >
                Реестр не загружен
              </Badge>
            )}
            {syncing && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                Загружаем реестр из MyTKO… это занимает около минуты
              </span>
            )}
          </div>
        ) : null}
      </div>

      {/* Панель фильтров */}
      {/* IMP-28-FEC: полоса фильтров прозрачная поверх общего градиента */}
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            className="h-11 pl-8 text-sm sm:h-9"
            placeholder="Код КП или адрес…"
            aria-label="Поиск площадки"
            value={query}
            disabled={syncing}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Select value={city} onValueChange={onCityChange} disabled={syncing}>
          <SelectTrigger
            className="h-11 w-[150px] text-sm sm:h-9 sm:w-[190px]"
            aria-label="Город"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_CITIES}>Все города</SelectItem>
            {SERVICE_CITIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {meta != null && meta.areasSyncedAt === null && meta.areasCount === 0 && (
          <Button
            className="min-h-11 sm:min-h-9"
            onClick={() => void syncAreas()}
            disabled={syncing}
          >
            {syncing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <MapPinned className="h-4 w-4" aria-hidden />
            )}
            Загрузить реестр
          </Button>
        )}
      </div>

      {/* Список */}
      {fetching && meta != null && (
        <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden" role="progressbar" aria-label="Обновление списка">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-primary/70" />
        </div>
      )}
      {loading ? (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 sm:p-4" role="status" aria-label="Загрузка реестра">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <>
          <EmptyState
            icon={WifiOff}
            title="Не удалось загрузить реестр"
            hint="Проверьте связь и попробуйте ещё раз."
          />
          <div className="flex justify-center pb-4">
            <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={() => void load(page)}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              Повторить
            </Button>
          </div>
        </>
      ) : registryEmpty ? (
        <EmptyState
          icon={MapPinned}
          title="Реестр пуст — загрузите из MyTKO"
          hint="Список контейнерных площадок подтягивается из личного кабинета MyTKO. Загрузка занимает около минуты."
        >
          <Button className="min-h-11 sm:min-h-9" onClick={() => void syncAreas()} disabled={syncing}>
            {syncing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <MapPinned className="h-4 w-4" aria-hidden />
            )}
            {syncing ? 'Загружаем… около минуты' : 'Загрузить реестр'}
          </Button>
        </EmptyState>
      ) : areas.length === 0 ? (
        <EmptyState
          icon={SearchCheck}
          title="Ничего не найдено"
          hint={
            isFiltered
              ? 'Попробуйте изменить запрос или выбрать другой город.'
              : 'В реестре пока нет площадок — обновите его из MyTKO.'
          }
        />
      ) : (
        <>
          {/* Таблица (md+) */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4" aria-busy={syncing}>
            <div className="mx-auto max-w-4xl">
              {/* IMP-26-09: честный кап отрисовки накопленного списка */}
              {overCap && (
                <p role="note" className="mb-3 text-center text-xs text-muted-foreground">
                  Показаны первые {RENDER_CAP} из {total} найденных — уточните поиск
                </p>
              )}
              {/* IMP-28-FEC: таблица — стеклянная панель (glass даёт кромку вместо border) */}
              {/* IMP-33-10: рендер только активной ветки. isDesktop === null (SSR и первый
                  кадр) — обе ветки с прежней CSS-разводкой (hidden md:block / md:hidden);
                  после монтирования — только активная, второй map по visibleAreas больше не
                  выполняется (≈1000 → ≈500 элементов на ввод символа в поиск). Empty/loading-
                  состояния — общий тернарник выше (не дублируются), KpFocus-кнопки живут
                  в обеих ветках как раньше (AreasTable/AreasCards). */}
              {isDesktop === null ? (
                <>
                  <AreasTable
                    className="glass hidden overflow-x-auto rounded-2xl md:block"
                    visibleAreas={visibleAreas}
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onSortChange={onSortChange}
                  />
                  <AreasCards className="space-y-2 md:hidden" visibleAreas={visibleAreas} />
                </>
              ) : isDesktop ? (
                <AreasTable
                  className="glass overflow-x-auto rounded-2xl"
                  visibleAreas={visibleAreas}
                  sortKey={sortKey}
                  sortDir={sortDir}
                  onSortChange={onSortChange}
                />
              ) : (
                <AreasCards className="space-y-2" visibleAreas={visibleAreas} />
              )}

              {/* IMP-26-09: merge-пагинация — счётчик + «Показать ещё» вместо постраничных кнопок */}
              <div className="mt-4 flex flex-col items-center gap-2">
                {/* IMP-28-FEC: счётчик — стеклянная капсула в паре с полупрозрачной outline-кнопкой */}
                <p className="glass rounded-full px-3 py-1 text-center text-xs text-muted-foreground tabular-nums">
                  {/* IMP-26-REV-3: «Загружено», не «Показано» — рендер может быть ограничен капом (note выше) */}
                  Загружено {areas.length} из {total}
                </p>
                <Button
                  variant="outline"
                  className="min-h-11 px-4 sm:min-h-9"
                  disabled={areas.length >= total || loading || fetching || syncing}
                  onClick={() => {
                    if (loadingMoreRef.current) return; // IMP-26-09: гвард double-click
                    loadingMoreRef.current = true;
                    setPage((p) => p + 1);
                  }}
                >
                  {fetching ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  )}
                  Показать ещё
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
