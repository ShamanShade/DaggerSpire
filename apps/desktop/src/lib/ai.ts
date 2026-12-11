/**
 * Optional AI helper. Uses the person's own API key (Settings → Application → AI assistant), sent straight
 * from this computer to the provider they chose. Nothing generated is saved until the GM approves it.
 */
import { httpFetch } from './net.ts';

type AiSettings = { aiProvider: 'anthropic' | 'gemini' | 'openai' | 'none'; aiModel: string; aiKey: string; aiBaseUrl?: string };
const settings = (): AiSettings => {
  try {
    return { aiProvider: 'none', aiModel: '', aiKey: '', ...JSON.parse(localStorage.getItem('ds-settings') ?? '{}') };
  } catch {
    return { aiProvider: 'none', aiModel: '', aiKey: '' };
  }
};
export const aiReady = () => {
  const s = settings();
  return s.aiProvider !== 'none' && (!!s.aiKey || (s.aiProvider === 'openai' && !!s.aiBaseUrl));
};
export const DEFAULT_MODELS = { anthropic: 'claude-sonnet-5-5', gemini: 'gemini-3.5-flash', openai: 'gpt-4o-mini' } as const;

const SYSTEM =
  'You help a Game Master prepare a Daggerheart-compatible tabletop campaign. Write original content only: never quote or reproduce published rulebook text, ' +
  'adventures, characters or settings. Mark mechanics you invent as homebrew suggestions. Be concise and evocative.';

export async function askAi(prompt: string, opts: { json?: boolean } = {}): Promise<string> {
  const s = settings();
  if (!aiReady()) throw new Error('Set up the AI assistant first: Settings → Application → AI assistant.');
  const model = s.aiModel || DEFAULT_MODELS[s.aiProvider as keyof typeof DEFAULT_MODELS];
  const user = opts.json ? `${prompt}\n\nReply with only a JSON object, no commentary or code fences.` : prompt;
  let res: Response;
  try {
    if (s.aiProvider === 'anthropic') {
      res = await httpFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': s.aiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model, max_tokens: 2000, system: SYSTEM, messages: [{ role: 'user', content: user }] }),
      });
    } else if (s.aiProvider === 'gemini') {
      res = await httpFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': s.aiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: user }] }] }),
      });
    } else {
      const base = (s.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      res = await httpFetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(s.aiKey ? { authorization: `Bearer ${s.aiKey}` } : {}) },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }] }),
      });
    }
  } catch {
    throw new Error("Couldn't reach the AI provider. Check your internet connection.");
  }
  const out: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`AI request failed: ${out.error?.message ?? res.status}`);
  if (s.aiProvider === 'anthropic') return (out.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
  if (s.aiProvider === 'gemini') return (out.candidates?.[0]?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
  return out.choices?.[0]?.message?.content ?? '';
}

/** Pulls the first JSON object out of a model reply. */
export function parseJsonReply<T = Record<string, unknown>>(text: string): T {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The AI reply was not in the expected format. Try again.');
  return JSON.parse(m[0]) as T;
}
