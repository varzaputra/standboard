import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  BrainCircuit,
  Loader2,
  RotateCcw,
  Send,
  User as UserIcon,
} from 'lucide-react';
import type { Division } from '../types/standup';
import {
  AI_MODELS,
  AI_PERSONAS,
  AI_QUICK_PROMPTS,
  type AiAssistantChatController,
} from '../hooks/useAiAssistantChat';

interface AiCoachViewProps {
  division: Division;
  chat: AiAssistantChatController;
}

export const AiCoachView: React.FC<AiCoachViewProps> = ({ division, chat }) => {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [chat.messages, chat.sending]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || chat.sending) return;
    const text = input;
    setInput('');
    void chat.sendMessage(text);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-medium text-[#6B7973]">
            Standup AI Assistant · {division.name}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#17211D] sm:text-3xl">
            AI Assistant
          </h1>
          <p className="mt-1 text-sm text-[#5D6B65]">
            Multi-turn Gemini standup coach grounded in your team&apos;s live check-ins, blockers, and tasks. Also available via the floating icon on any page.
          </p>
        </div>

        <button
          type="button"
          onClick={chat.resetThread}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCDAD2] bg-white px-3.5 py-2 text-xs font-semibold text-[#37433E] hover:bg-[#F3F2EC] whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          New Thread
        </button>
      </div>

      {/* Controls Bar: Role Persona + Model + High Thinking Toggle */}
      <section className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E6E4DD] bg-white p-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <label
            htmlFor="chat-persona-select"
            className="block text-[11px] font-semibold text-[#6B7973]"
          >
            Assistant Role
          </label>
          <select
            id="chat-persona-select"
            value={chat.rolePersona}
            onChange={(e) => chat.setRolePersona(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-xs font-semibold text-[#17211D] focus:border-[#0B6B53] focus:outline-none"
          >
            {AI_PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-4">
          <label
            htmlFor="chat-model-select"
            className="block text-[11px] font-semibold text-[#6B7973]"
          >
            Gemini Model
          </label>
          <select
            id="chat-model-select"
            value={chat.highThinking ? 'gemini-4-carbon' : chat.model}
            disabled={chat.highThinking}
            onChange={(e) => chat.setModel(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3 py-2 text-xs font-semibold text-[#17211D] focus:border-[#0B6B53] focus:outline-none disabled:opacity-70"
          >
            {AI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end lg:col-span-3">
          <button
            type="button"
            onClick={() => chat.setHighThinking((v) => !v)}
            aria-pressed={chat.highThinking}
            className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              chat.highThinking
                ? 'border-[#0B6B53] bg-[#EAF7F2] text-[#0B6B53]'
                : 'border-[#DCDAD2] bg-white text-[#52605A] hover:bg-[#F6F5F0]'
            }`}
          >
            <BrainCircuit className="h-4 w-4" />
            High Thinking: {chat.highThinking ? 'ON' : 'OFF'}
          </button>
        </div>
      </section>

      {/* Main Scrollable Chat Workspace */}
      <section className="flex flex-col rounded-2xl border border-[#E6E4DD] bg-white">
        {/* Quick Prompts */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#F0EFEA] px-3.5 py-3 sm:px-5">
          {AI_QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void chat.sendMessage(q)}
              disabled={chat.sending}
              className="rounded-xl border border-[#E4E2DA] bg-[#FAF9F5] px-3 py-1.5 text-left text-xs font-medium text-[#37433E] transition-colors hover:border-[#0B6B53]/40 hover:bg-[#EAF7F2] hover:text-[#0B6B53] disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Thread */}
        <div
          ref={scrollRef}
          className="h-[48dvh] min-h-[280px] flex-1 space-y-4 overflow-y-auto p-3.5 sm:h-[430px] sm:p-5"
        >
          {chat.messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 sm:gap-3 ${
                  isUser ? 'flex-row-reverse' : ''
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    isUser
                      ? 'bg-[#17211D] text-white'
                      : 'bg-[#EAF7F2] text-[#0B6B53]'
                  }`}
                >
                  {isUser ? (
                    <UserIcon className="h-4 w-4" />
                  ) : (
                    <Bot className="h-4 w-4" />
                  )}
                </div>

                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[82%] sm:px-4 sm:py-3 ${
                    isUser
                      ? 'bg-[#134E3E] text-white'
                      : 'border border-[#ECEAE3] bg-[#FCFBF9] text-[#1F2A26]'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                  <div
                    className={`mt-2 text-[11px] tabular-nums ${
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
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EAF7F2] text-[#0B6B53]">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
              <div className="rounded-2xl border border-[#ECEAE3] bg-[#FAF9F5] px-4 py-3 text-xs font-medium text-[#52605A]">
                {chat.highThinking
                  ? 'Reasoning deeply with Gemini 4 Carbon (High Thinking)...'
                  : 'Generating response...'}
              </div>
            </div>
          )}
        </div>

        {chat.error && (
          <div
            role="alert"
            className="mx-3.5 mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 sm:mx-5"
          >
            {chat.error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-[#F0EFEA] p-3 sm:gap-2.5 sm:p-4"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about velocity, blockers, or check in..."
            aria-label="Message StandBoard AI Assistant"
            className="min-w-0 flex-1 rounded-xl border border-[#DCDAD2] bg-[#FAF9F5] px-3.5 py-2.5 text-base text-[#17211D] focus:border-[#0B6B53] focus:bg-white focus:outline-none sm:px-4 sm:text-sm"
          />
          <button
            type="submit"
            disabled={chat.sending || !input.trim()}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#0B6B53] px-4 text-xs font-semibold text-white hover:bg-[#085441] disabled:opacity-50 whitespace-nowrap shrink-0 sm:h-10"
          >
            <Send className="h-3.5 w-3.5" />
            Send
          </button>
        </form>
      </section>
    </div>
  );
};
