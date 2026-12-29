import {LocalAssistant} from "../components/LocalAssistant";
import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { CopilotActionSuggestion, CopilotClaimType, CopilotMessage } from '../types';

interface CopilotScreenProps {
  messages: CopilotMessage[];
  onOpenRecipe?:(id:string)=>void;
  onNavigateKitchen?:(screen:'recipes'|'meal-planner')=>void;
  onAsk: (question: string) => Promise<void>;
  onConfirmAction: (messageId: string, action: CopilotActionSuggestion) => Promise<void>;
}

const SUGGESTED_QUESTIONS = [
  'What is on my shopping list?', 'Which items have no expiry date?', 'What meals are planned for Monday?', 'What did I discard most recently?',
  'What can I cook tonight?', 'Aaj khane mein kya banaye?', '20 minute mein kya bana sakti hoon?',
  'What is expiring this week?',
  'Do I need to buy milk?',
  'Can I prepare dinner without buying anything?',
  'What did I waste this month?',
  'Suggest an affordable vegetarian meal plan',
  'Which products are running low?',
];

const CLAIM_BADGE: Record<CopilotClaimType, { label: string; cls: string }> = {
  verified_household: {
    label: 'Verified household data',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  },
  calculated_stat: {
    label: 'Calculated statistics',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  },
  estimated_prediction: {
    label: 'Estimated prediction',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  },
  ai_recommendation: {
    label: 'Kitchen recommendation',
    cls: 'bg-haven-100 text-haven-800 dark:bg-haven-900 dark:text-haven-200',
  },
};

export const CopilotScreen: React.FC<CopilotScreenProps> = ({
  messages,
  onOpenRecipe,onNavigateKitchen,
  onAsk,
  onConfirmAction,
}) => {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);

  const handleAsk = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || isSending) return;
    setInput('');
    setIsSending(true);
    try {
      await onAsk(q);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-4 pb-32 animate-fade-in max-w-2xl mx-auto">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-haven-600" />
          <span>HAVEN Copilot</span>
        </h1>
        <p className="text-xs text-slate-500">
          Grounded household assistant — retrieves real inventory, expiry, meal plans, and waste records
        </p>
      </div>

      <LocalAssistant messages={messages}/>
      {/* Quick Prompts */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={isSending}
            onClick={() => handleAsk(q)}
            className="px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap hover:border-haven-500 transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation Thread */}
      <div className="glass-panel p-4 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3 min-h-[280px] max-h-[55vh] overflow-y-auto">
        {messages.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Cpu className="w-8 h-8 text-haven-600 mx-auto" />
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Ask anything about your kitchen
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Every response distinguishes verified pantry records from calculated stats and estimated predictions, and asks confirmation before changing your lists.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-line ${
                  msg.role === 'user'
                    ? 'bg-haven-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                {msg.role === 'assistant' && msg.claimType && (
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        CLAIM_BADGE[msg.claimType].cls
                      }`}
                    >
                      {CLAIM_BADGE[msg.claimType].label}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-medium">
                      {msg.llmActive ? `AI (${msg.provider})` : 'Deterministic Rule Engine'}
                    </span>
                  </div>
                )}

                <div>{msg.content}</div>
                {msg.navigationTarget&&onNavigateKitchen&&<button className="mt-2 mr-2 text-xs text-haven-700 dark:text-haven-200 font-semibold rounded-lg border px-2 py-1" onClick={()=>onNavigateKitchen(msg.navigationTarget!)}>Open {msg.navigationTarget==='meal-planner'?'meal planner':'Kitchen'}</button>}{msg.recipeIds?.map((id,i)=><button key={id} className="mt-2 mr-2 text-xs text-haven-700 dark:text-haven-200 font-semibold rounded-lg border px-2 py-1" onClick={()=>onOpenRecipe?.(id)} disabled={!onOpenRecipe}>Open recipe {i+1}</button>)}

                {msg.role === 'assistant' && (msg.toolsUsed?.length ?? 0) > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 text-[10px] text-slate-400">
                    <Wrench className="w-3 h-3" />
                    <span>Tools: {msg.toolsUsed?.join(', ')}</span>
                  </div>
                )}

                {msg.role === 'assistant' && msg.actionSuggestion && (
                  <div className="mt-2.5">
                    {msg.actionApplied ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Added to shopping list
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onConfirmAction(msg.id, msg.actionSuggestion!)}
                        className="px-3 py-1.5 rounded-xl bg-haven-600 hover:bg-haven-700 text-white font-semibold text-[11px] inline-flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Confirm: {msg.actionSuggestion.label}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAsk(input);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask: What can I cook tonight? or Do I need to buy milk?"
          className="flex-1 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-haven-600"
        />
        <button
          type="submit"
          disabled={isSending || !input.trim()}
          aria-label="Send question"
          className="px-4 py-3 rounded-2xl bg-haven-600 hover:bg-haven-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5"
        >
          <Send className="w-4 h-4" />
          <span>Ask</span>
        </button>
      </form>
    </div>
  );
};
