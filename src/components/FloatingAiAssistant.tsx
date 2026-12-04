import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  BrainCircuit,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  SlidersHorizontal,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { Division } from '../types/standup';
import {
  AI_MODELS,
  AI_PERSONAS,
  AI_QUICK_PROMPTS,
  type AiAssistantChatController,
} from '../hooks/useAiAssistantChat';

interface FloatingAiAssistantProps {
  division: Division;
  chat: AiAssistantChatController;
  onOpenFullPage: () => void;
}

export const FloatingAiAssistant: React.FC<FloatingAiAssistantProps> = ({
  division,
  chat,
  onOpenFullPage,
}) => {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [input, setInput] = useState('');

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [chat.messages, chat.sending, open, expanded]);

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || chat.sending) return;
    const text = input;
    setInput('');
    void chat.sendMessage(text);
  };

  const userTurnsCount = chat.messages.filter((m) => m.role === 'user').length;

  return (
    <>
      {/* Subtle backdrop when expanded on desktop or open on mobile */}
      {open && expanded && (
        <div
          className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]"
          onClick={() => setExpanded(false)}
          aria-hidden="true"
        />
      )}

      {open ? (
        <section
          role="dialog"
          aria-label="StandBoard AI Assistant"
          className={`fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-[#D8D6CE] bg-white shadow-2xl transition-all duration-200 ${
            expanded
              ? 'inset-2.5 sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(760px,calc(100dvh-2.5rem))] sm:w-[min(680px,calc(100vw-2.5rem))]'
              : 'inset-x-2.5 bottom-3 top-14 sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(580px,calc(100dvh-3rem))] sm:w-[410px]'
          }`}
        >
          {/* Panel Header */}
          <header className="flex items-center justify-between gap-2 bg-[#134E3E] px-3.5 py-2.5 text-white sm:px-4 sm:py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Bot className="h-4 w-4 text-emerald-100" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold leading-tight">
                  AI Assistant
                </div>
                <div className="truncate text-[11px] text-emerald-100/80">
                  {division.name}
                  {chat.highThinking ? ' · High Thinking' : ''}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                aria-label="Toggle assistant settings"
                aria-pressed={showSettings}
                title="Role & model settings"
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                  showSettings
                    ? 'bg-white/25 text-white'
                    : 'text-emerald-100 hover:bg-white/15 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={chat.resetThread}
                aria-label="Start new chat thread"
                title="New thread"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-emerald-100 transition-colors hover:bg-white/15 hover:text-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? 'Compact assistant panel' : 'Expand assistant panel'}
                title={expanded ? 'Compact size' : 'Expand'}
                className="hidden h-9 w-9 items-center justify-center rounded-lg text-emerald-100 transition-colors hover:bg-white/15 hover:text-white sm:inline-flex"
              >
                {expanded ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimize AI Assistant"
                title="Close"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-emerald-100 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Collapsible Settings Drawer */}
          {showSettings && (
            <div className="space-y-2.5 border-b border-[#ECEAE3] bg-[#FAF9F5] px-4 py-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="floating-chat-persona"
                    className="block text-[11px] font-semibold text-[#6B7973]"
                  >
                    Role
                  </label>
                  <select
                    id="floating-chat-persona"
                    value={chat.rolePersona}
                    onChange={(e) => chat.setRolePersona(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCDAD2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#17211D] focus:border-[#0B6B53] focus:outline-none"
                  >
                    {AI_PERSONAS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="floating-chat-model"
                    className="block text-[11px] font-semibold text-[#6B7973]"
                  >
                    Model
                  </label>
                  <select
                    id="floating-chat-model"
                    value={chat.highThinking ? 'gemini-4-carbon' : chat.model}
                    disabled={chat.highThinking}
                    onChange={(e) => chat.setModel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DCDAD2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#17211D] focus:border-[#0B6B53] focus:outline-none disabled:opacity-70"
                  >
                    {AI_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => chat.setHighThinking((v) => !v)}
                  aria-pressed={chat.highThinking}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    chat.highThinking
                      ? 'border-[#0B6B53] bg-[#EAF7F2] text-[#0B6B53]'
                      : 'border-[#DCDAD2] bg-white text-[#52605A] hover:bg-[#F3F2EC]'
                  }`}
                >
                  <BrainCircuit className="h-3.5 w-3.5" />
                  High Thinking: {chat.highThinking ? 'ON' : 'OFF'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setExpanded(false);
                    onOpenFullPage();
                  }}
                  className="text-xs font-semibold text-[#0B6B53] hover:underline"
                >
                  Open full workspace →
                </button>
              </div>
            </div>
          )}

          {/* Quick Prompts (shown before user sends first message) */}
          {userTurnsCount === 0 && (
            <div className="flex flex-wrap gap-1.5 border-b border-[#F0EFEA] bg-[#FCFBF9] px-4 py-2.5">
              {AI_QUICK_PROMPTS.slice(0, 3).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void chat.sendMessage(q)}
                  disabled={chat.sending}
                  className="rounded-lg border border-[#E4E2DA] bg-white px-2.5 py-1 text-left text-[11px] font-medium text-[#37433E] transition-colors hover:border-[#0B6B53]/40 hover:bg-[#EAF7F2] hover:text-[#0B6B53] disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* Scrollable Messages */}
          <div
            ref={scrollRef}
            className="flex-1 space-y-3 overflow-y-auto bg-white p-4"
          >
            {chat.messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${
                    isUser ? 'flex-row-reverse' : ''
                  }`}
                >
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      isUser
                        ? 'bg-[#17211D] text-white'
                        : 'bg-[#EAF7F2] text-[#0B6B53]'
                    }`}
                  >
                    {isUser ? (
                      <UserIcon className="h-3.5 w-3.5" />
                    ) : (
                      <Bot className="h-3.5 w-3.5" />
                    )}
                  </div>

                  <div
                    className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      isUser
                        ? 'bg-[#134E3E] text-white'
                        : 'border border-[#ECEAE3] bg-[#FCFBF9] text-[#1F2A26]'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                    <div
                      className={`mt-1.5 text-[10px] tabular-nums ${
                        isUser ? 'text-emerald-200/80' : 'text-[#7A8782]'
                      }`}
                    >
                      {msg.timestamp}
                      {msg.model ? ` · ${msg.model}` : ''}
                      {msg.thinkingUsed ? ' · High Thinking' : ''}
                    </div>
                  </div>
                </div>
              );
            })}

            {chat.sending && (
              <div className="flex items-start gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EAF7F2] text-[#0B6B53]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </div>
                <div className="rounded-2xl border border-[#ECEAE3] bg-[#FAF9F5] px-3.5 py-2 text-xs font-medium text-[#52605A]">
                  {chat.highThinking
                    ? 'Reasoning deeply (High Thinking)...'
                    : 'Thinking...'}
                </div>
              </div>
            )}
          </div>

          {chat.error && (
            <div
              role="alert"
              className="mx-4 mb-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {chat.error}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[#ECEAE3] bg-[#FAF9F5] p-3"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask AI Assistant..."
              aria-label="Message floating AI Assistant"
              className="min-w-0 flex-1 rounded-xl border border-[#DCDAD2] bg-white px-3.5 py-2.5 text-base text-[#17211D] focus:border-[#0B6B53] focus:outline-none sm:py-2 sm:text-sm"
            />
            <button
              type="submit"
              disabled={chat.sending || !input.trim()}
              aria-label="Send message to AI Assistant"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B6B53] text-white transition-colors hover:bg-[#085441] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      ) : (
        /* Floating Launcher Button — sits cleanly above mobile bottom bar */
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open StandBoard AI Assistant"
          className="fixed bottom-[4.5rem] right-3.5 z-40 inline-flex h-12 w-12 items-center justify-center gap-2.5 rounded-2xl bg-[#134E3E] text-sm font-semibold text-white shadow-lg ring-1 ring-white/15 transition-all hover:-translate-y-0.5 hover:bg-[#0B6B53] hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-[#0B6B53] focus:ring-offset-2 sm:h-auto sm:w-auto sm:px-4 sm:py-3 lg:bottom-5 lg:right-5"
        >
          <span className="relative flex h-6 w-6 items-center justify-center">
            <Bot className="h-5 w-5" />
            {chat.sending && (
              <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-300 animate-pulse" />
            )}
          </span>
          <span className="hidden sm:inline">AI Assistant</span>
        </button>
      )}
    </>
  );
};
