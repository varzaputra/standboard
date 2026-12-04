import { useCallback, useState } from 'react';
import type { ChatMessage, Division } from '../types/standup';
import { workspaceApi } from '../services/workspaceApi';
import { buildChatHistoryPayload } from '../utils/standupLogic';

export const AI_PERSONAS = [
  {
    id: 'scrum-coach',
    label: 'Agile Scrum Coach',
    desc: 'Sharpen daily updates, structure 15-minute standups, and unblock handoffs.',
  },
  {
    id: 'velocity-analyst',
    label: 'Velocity & Risk Analyst',
    desc: 'Diagnose sprint bottlenecks, carry-over drift, and delivery risks.',
  },
  {
    id: 'interviewer',
    label: 'Async Standup Interviewer',
    desc: 'Conducts a guided text standup interview and formats your 3-part check-in.',
  },
] as const;

export const AI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Balanced)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Fast)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Complex)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep Reasoning)' },
] as const;

export const AI_QUICK_PROMPTS = [
  'Summarize today’s active blockers and who can unblock them.',
  'Draft a concise 15-minute standup agenda for our team.',
  'Interview me for today’s standup—ask one question at a time.',
  'Analyze our overdue tasks and recommend priority trade-offs.',
] as const;

export interface AiAssistantChatController {
  rolePersona: string;
  setRolePersona: (role: string) => void;
  model: string;
  setModel: (model: string) => void;
  highThinking: boolean;
  setHighThinking: (value: boolean | ((prev: boolean) => boolean)) => void;
  messages: ChatMessage[];
  sending: boolean;
  error: string | null;
  sendMessage: (text: string) => Promise<void>;
  resetThread: () => void;
}

export function useAiAssistantChat(division: Division | null): AiAssistantChatController {
  const [rolePersona, setRolePersona] = useState<string>('scrum-coach');
  const [model, setModel] = useState<string>('gemini-4-hydrogen');
  const [highThinking, setHighThinking] = useState<boolean>(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome-1',
      role: 'model',
      text: `Hi! I'm your StandBoard AI Assistant. Ask me in Bahasa Indonesia or English to diagnose blockers, prepare a manager velocity recap, run a standup check-in, or toggle High Thinking mode for deep sprint reasoning.`,
      model: 'gemini-4-hydrogen',
      timestamp: 'Ready',
    },
  ]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending || !division) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      const historyPayload = buildChatHistoryPayload(messages);
      setMessages((prev) => [...prev, userMsg]);
      setSending(true);
      setError(null);

      try {
        const res = await workspaceApi.sendChat({
          history: historyPayload,
          message: trimmed,
          rolePersona,
          model: highThinking ? 'gemini-4-carbon' : model,
          highThinking,
          divisionId: division.id,
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            text: res.reply,
            model: res.model,
            thinkingUsed: res.thinkingUsed,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        ]);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to reach Gemini assistant.'
        );
      } finally {
        setSending(false);
      }
    },
    [division, highThinking, messages, model, rolePersona, sending]
  );

  const resetThread = useCallback(() => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'model',
        text: `Started a fresh thread${division ? ` for ${division.name}` : ''}. How can I help with today's standup or sprint velocity?`,
        model: highThinking ? 'gemini-4-carbon' : model,
        timestamp: 'Ready',
      },
    ]);
    setError(null);
  }, [division, highThinking, model]);

  return {
    rolePersona,
    setRolePersona,
    model,
    setModel,
    highThinking,
    setHighThinking,
    messages,
    sending,
    error,
    sendMessage,
    resetThread,
  };
}
