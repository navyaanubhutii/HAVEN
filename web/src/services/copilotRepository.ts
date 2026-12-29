import { supabase } from '../lib/supabase';
import { CopilotMessage } from '../types';

export const GUEST_COPILOT_KEY = 'haven_guest_copilot_v3';

export function loadGuestCopilotMessages(): CopilotMessage[] {
  const saved = localStorage.getItem(GUEST_COPILOT_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as CopilotMessage[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore
    }
  }
  return [];
}

export function saveGuestCopilotMessages(messages: CopilotMessage[]): void {
  localStorage.setItem(GUEST_COPILOT_KEY, JSON.stringify(messages.slice(-40)));
}

export async function ensureCloudCopilotConversation(
  householdId: string,
  userId: string
): Promise<string> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const { data: existing, error: selErr } = await supabase
    .from('copilot_conversations')
    .select('id')
    .eq('household_id', householdId)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (selErr) throw new Error(selErr.message || 'Failed to load copilot history.');
  if (existing?.id) return existing.id;

  const { data: created, error: insErr } = await supabase
    .from('copilot_conversations')
    .insert({
      household_id: householdId,
      user_id: userId,
      title: 'HAVEN Copilot',
    })
    .select('id')
    .single();

  if (insErr || !created) throw new Error(insErr?.message || 'Failed to start copilot conversation.');
  return created.id;
}

export async function fetchCloudCopilotMessages(
  householdId: string,
  userId: string
): Promise<CopilotMessage[]> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const convId = await ensureCloudCopilotConversation(householdId, userId);

  const { data, error } = await supabase
    .from('copilot_messages')
    .select('id, role, content, claim_type, tools_used, action_suggestion, created_at')
    .eq('conversation_id', convId)
    .eq('household_id', householdId)
    .order('created_at', { ascending: true })
    .limit(40);

  if (error) throw new Error(error.message || 'Failed to load copilot messages.');
  return (data || []).map((row: any) => ({
    id: row.id,
    role: row.role,
    content: row.content,
    claimType: row.claim_type ?? undefined,
    toolsUsed: Array.isArray(row.tools_used) ? row.tools_used : [],
    actionSuggestion: row.action_suggestion ?? null,
    createdAt: row.created_at,
  }));
}

export async function saveCloudCopilotMessage(params: {
  householdId: string;
  userId: string;
  message: Omit<CopilotMessage, 'id' | 'createdAt'>;
}): Promise<CopilotMessage> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const convId = await ensureCloudCopilotConversation(params.householdId, params.userId);

  const { data, error } = await supabase
    .from('copilot_messages')
    .insert({
      conversation_id: convId,
      household_id: params.householdId,
      role: params.message.role,
      content: params.message.content,
      claim_type: params.message.claimType ?? null,
      tools_used: params.message.toolsUsed ?? [],
      action_suggestion: params.message.actionSuggestion ?? null,
    })
    .select('id, role, content, claim_type, tools_used, action_suggestion, created_at')
    .single();

  if (error || !data) throw new Error(error?.message || 'Failed to persist copilot message.');
  return {
    id: data.id,
    role: data.role,
    content: data.content,
    claimType: data.claim_type ?? undefined,
    toolsUsed: Array.isArray(data.tools_used) ? data.tools_used : [],
    actionSuggestion: data.action_suggestion ?? null,
    createdAt: data.created_at,
  };
}
