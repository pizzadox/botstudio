'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Headset, Loader2, RotateCcw, Send, X } from 'lucide-react';
import { api } from '@/lib/client-api';
import type { EngineMessage, EngineState, FlowButton } from '@/lib/flow-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface ChatItem {
  id?: string;
  role: 'user' | 'bot';
  text: string;
  buttons?: FlowButton[];
  operator?: boolean;
}

interface SimulateResponse {
  messages: EngineMessage[];
  state: EngineState;
  needsOperator?: boolean;
  conversationId?: string;
}

export default function TestChat({
  botId,
  onClose,
  onOpenInbox,
}: {
  botId: string;
  onClose: () => void;
  onOpenInbox?: () => void;
}) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [convClosed, setConvClosed] = useState(false);
  const stateRef = useRef<EngineState | null>(null);
  const convRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  // IMP-FE21-08: поколение выполнения run() — инвалидируется при новом старте/сбросе/закрытии
  const runIdRef = useRef(0);
  const storageKey = `botstudio_test_conv_${botId}`;

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    });
  };

  const run = useCallback(
    async (input: string | null) => {
      // IMP-FE21-08: инкремент поколения инвалидирует все предыдущие выполнения
      const myRunId = ++runIdRef.current;
      setTyping(true);
      try {
        const res = await api<SimulateResponse>(`/api/bots/${botId}/simulate`, {
          method: 'POST',
          body: JSON.stringify({
            input,
            state: stateRef.current,
            conversationId: convRef.current,
          }),
        });
        // Ответ устаревшего поколения (чат закрыли/сбросили) — ничего не сетим
        if (myRunId !== runIdRef.current) return;
        stateRef.current = res.state;
        if (res.conversationId) {
          convRef.current = res.conversationId;
          setConversationId(res.conversationId);
          try {
            window.localStorage.setItem(storageKey, res.conversationId);
          } catch {
            /* ignore */
          }
        }
        for (const m of res.messages) {
          setItems((prev) => [...prev, { role: 'bot', text: m.text, buttons: m.buttons }]);
          await new Promise((r) => setTimeout(r, 250));
          // 250мс-анимация между репликами тоже подчиняется поколению
          if (myRunId !== runIdRef.current) return;
        }
      } catch {
        if (myRunId !== runIdRef.current) return;
        setItems((prev) => [
          ...prev,
          { role: 'bot', text: '⚠️ Ошибка выполнения сценария. Попробуйте ещё раз.' },
        ]);
      } finally {
        // typing сбрасывает только актуальное поколение — иначе погасим индикатор новой генерации
        if (myRunId === runIdRef.current) {
          setTyping(false);
          scrollToBottom();
        }
      }
    },
    [botId]
  );

  // Старт диалога при открытии; если диалог уже передан оператору — восстанавливаем его
  useEffect(() => {
    let cancelled = false;
    const saved = (() => {
      try {
        return window.localStorage.getItem(storageKey);
      } catch {
        return null;
      }
    })();

    const startFresh = () => {
      stateRef.current = null;
      seenIdsRef.current = new Set();
      run(null);
    };

    if (saved) {
      api<{
        conversation: { status: string };
        messages: { id: string; role: string; text: string; nodeId?: string | null }[];
      }>(`/api/conversations/${saved}`)
        .then((d) => {
          if (cancelled) return;
          convRef.current = saved;
          setConversationId(saved);
          setConvClosed(d.conversation.status === 'closed');
          for (const m of d.messages) {
            seenIdsRef.current.add(m.id);
            setItems((prev) => [
              ...prev,
              { id: m.id, role: m.role === 'user' ? 'user' : 'bot', text: m.text, operator: m.nodeId === '__operator' },
            ]);
          }
        })
        .catch(() => {
          if (cancelled) return;
          try {
            window.localStorage.removeItem(storageKey);
          } catch {
            /* ignore */
          }
          startFresh();
        });
    } else {
      startFresh();
    }

    return () => {
      cancelled = true;
      // IMP-FE21-08: закрытие чата (размонтирование) инвалидирует выполняющийся run()
      runIdRef.current++;
    };
  }, [botId]);

  // Проверка новых сообщений оператора (после передачи диалога)
  const poll = useCallback(async () => {
    if (!convRef.current) return;
    try {
      // IMP-34-FE17: take=50 — последние 50 сообщений вместо всей истории; новые
      // реплики добавляются по seenIdsRef (merge по id), лента не заменяется целиком
      const d = await api<{
        conversation: { needsOperator: boolean; status: string };
        messages: { id: string; role: string; text: string; nodeId?: string | null }[];
      }>(`/api/conversations/${convRef.current}?take=50`);
      let changed = false;
      for (const m of d.messages) {
        if (seenIdsRef.current.has(m.id)) continue;
        seenIdsRef.current.add(m.id);
        // Свои сообщения уже показаны локально; добавляем только реплики бота/оператора
        if (m.role === 'bot') {
          setItems((prev) => [
            ...prev,
            { id: m.id, role: 'bot', text: m.text, operator: m.nodeId === '__operator' },
          ]);
          changed = true;
        }
      }
      if (d.conversation.status === 'closed') setConvClosed((prev) => prev || true);
      if (changed) scrollToBottom();
    } catch {
      /* ignore polling errors */
    }
  }, []);

  useEffect(() => {
    if (!conversationId) return;
    // IMP-FE21-07: пауза поллинга на document.hidden (паттерн волны 20):
    // скрытая вкладка — интервал снят, возврат — немедленный poll + рестарт
    let timer: ReturnType<typeof setInterval> | null = null;
    const startTimer = () => {
      if (timer === null && !document.hidden) timer = setInterval(() => void poll(), 2500);
    };
    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stopTimer();
      } else {
        void poll();
        startTimer();
      }
    };
    // Помечаем уже существующие сообщения диалога как показанные
    void poll();
    startTimer();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [conversationId, poll]);

  const reset = () => {
    stateRef.current = null;
    convRef.current = null;
    seenIdsRef.current = new Set();
    setConversationId(null);
    setConvClosed(false);
    setItems([]);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
    run(null);
  };

  const send = (text: string) => {
    const t = text.trim();
    if (!t || typing) return;
    setItems((prev) => [...prev, { role: 'user', text: t }]);
    setInput('');
    scrollToBottom();
    run(t);
  };

  const lastBotWithButtons = [...items].reverse().find((i) => i.role === 'bot' && i.buttons?.length);

  return (
    // IMP-28-FEB: корень чата прозрачный (стекло даёт колонка-обёртка/Sheet)
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b p-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Bot className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-tight">Тестовый чат</div>
          {/* IMP-34-D14: подсказка статус-строки — 12px вместо 11px */}
          <div className="truncate text-xs text-muted-foreground">
            {conversationId && !convClosed
              ? 'диалог ведёт оператор'
              : typing
                ? 'бот печатает…'
                : convClosed
                  ? 'бот снова отвечает — сценарий продолжается'
                  : 'сценарий выполняется как в живом боте'}
          </div>
        </div>
        {/* IMP-34-D17: размеры icon-кнопок задаёт примитив buttonVariants (44px <sm) */}
        <Button
          variant="ghost"
          size="icon"
          title="Сбросить диалог"
          aria-label="Сбросить диалог"
          onClick={reset}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Закрыть чат">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {conversationId && (
        // IMP-28-FEB: янтарный баннер оператора — tint-паттерн 500/10-15 с dark-парой
        <div className="border-b bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
          <div className="flex items-start gap-2">
            <Headset className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              {convClosed
                ? 'Оператор закрыл обращение — бот снова отвечает сам. Продолжайте диалог или нажмите «Сбросить».'
                : 'Диалог передан оператору — он появился во «Входящих». Ответы оператора появятся здесь.'}
            </div>
            {onOpenInbox && !convClosed && (
              <button
                onClick={onOpenInbox}
                className="shrink-0 rounded font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Открыть
              </button>
            )}
          </div>
        </div>
      )}

      {/* IMP-28-FEB: лента — лёгкая подложка без blur (скорость скролла)
          IMP-34-D18: bg-muted/40 вместо glass-подложки card/60 — пузыри читаются на контрасте */}
      <div
        ref={scrollRef}
        aria-live="polite"
        aria-label="История сообщений тестового чата"
        className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/40 p-3 sm:p-4 dark:bg-muted/30"
      >
        {items.map((m, i) => (
          <div key={m.id ?? `local-${i}`} className={cn('flex min-w-0', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            {/* IMP-34-D18: пузырь бота — border + card/85 (как узлы канваса) вместо стекла;
                пузырь пользователя (bg-primary) не тронут */}
            <div
              className={cn(
                'max-w-[85%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2 text-sm leading-snug sm:max-w-[75%]',
                m.role === 'user'
                  ? 'rounded-br-md bg-primary text-primary-foreground'
                  : 'rounded-br-md border bg-card/85 dark:bg-card/90'
              )}
            >
              {m.operator && (
                // IMP-34-D14: маркировка «оператор» — пол 11px (было 10px)
                <div className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <Headset className="h-3 w-3" /> оператор
                </div>
              )}
              {m.text}
            </div>
          </div>
        ))}
        {typing && (
          <div className="flex justify-start">
            {/* IMP-34-D18: typing-пузырь — border + card/85; точки — авторская анимация typing-dot
                (globals.css: opacity + подъём, гасится в prefers-reduced-motion) */}
            <div className="flex items-center gap-1 rounded-2xl rounded-br-md border bg-card/85 px-3 py-2.5 dark:bg-card/90">
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/60 [animation-delay:0ms]" />
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/60 [animation-delay:150ms]" />
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/60 [animation-delay:300ms]" />
            </div>
          </div>
        )}
        {items.length === 0 && !typing && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Bot className="h-6 w-6" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Диалог ещё не начат</p>
              <p className="mt-1 max-w-[260px] text-sm text-muted-foreground">
                Нажмите «Сбросить», чтобы начать диалог
              </p>
            </div>
            <Button variant="outline" size="sm" className="mt-1" onClick={reset}>
              Начать диалог
            </Button>
          </div>
        )}
      </div>

      {lastBotWithButtons?.buttons && (
        // IMP-28-FEB: фон строки чипов прозрачен (следствие прозрачного корня :245)
        <div className="flex flex-wrap gap-2 border-t p-2.5">
          {lastBotWithButtons.buttons.map((b) => (
            // IMP-28-FEB: чипы — tint выразительнее (primary/10-15 по гайду)
            <button
              key={b.id}
              onClick={() => send(b.text)}
              disabled={typing}
              className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-primary/15"
            >
              {b.text}
            </button>
          ))}
        </div>
      )}

      <form
        className="flex items-center gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <Input
          placeholder={
            conversationId && !convClosed ? 'Сообщение оператору…' : 'Введите сообщение…'
          }
          aria-label="Текст сообщения"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={typing}
        />
        {/* IMP-34-D17: 44px-таргет на мобиле даёт примитив (было h-10 w-10) */}
        <Button
          type="submit"
          size="icon"
          className="shrink-0"
          disabled={typing || !input.trim()}
          aria-label="Отправить"
        >
          {typing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
    </div>
  );
}
