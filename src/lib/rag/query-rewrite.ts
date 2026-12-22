import OpenAI from 'openai'

/**
 * Query rewriting — two fixes learned from watching real queries hit the
 * pipeline, not designed upfront:
 *
 * 1. Conversational queries ("hi", "thanks") were going through full
 *    embedding + retrieval + rerank for no reason — wasted work, and
 *    sometimes a forced "best match" out of slides that have nothing to do
 *    with the greeting. Fix: detect these up front and short-circuit before
 *    any retrieval happens at all.
 * 2. Short queries (3-4 words, e.g. "sustainability plan Meridian") score
 *    worse in embedding search than a full sentence would — less context to
 *    match against. Fix: expand a short query into a fuller one before
 *    embedding it. (The production pattern this is based on does this as
 *    part of a broader intent-parsing step; this is just the one piece of
 *    it that's in scope here — see ARCHITECTURE.md § Searching.)
 */

const GREETING_PATTERN = /^(hi|hello|hey|hiya|yo|thanks|thank you|thx|bye|goodbye|good morning|good afternoon|good evening)[!.? ]*$/i
const EXPANSION_WORD_THRESHOLD = 4

export interface RewriteResult {
  isConversational: boolean
  searchQuery: string
  wasExpanded: boolean
}

export function isConversationalQuery(query: string): boolean {
  return GREETING_PATTERN.test(query.trim())
}

export function conversationalReply(): string {
  return "Hi! I search a set of indexed presentation decks — try asking something like \"what's our approach to leadership development\" or \"find decks about sustainability strategy.\""
}

export async function rewriteQuery(query: string): Promise<RewriteResult> {
  const trimmed = query.trim()

  if (isConversationalQuery(trimmed)) {
    return { isConversational: true, searchQuery: trimmed, wasExpanded: false }
  }

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length
  if (wordCount > EXPANSION_WORD_THRESHOLD || !hasRewriteLlm()) {
    // Either already a full query, or no LLM configured to expand one safely.
    // Expanding without a model risks distorting intent, so the honest
    // fallback here is a no-op — not a heuristic guess at what was meant.
    return { isConversational: false, searchQuery: trimmed, wasExpanded: false }
  }

  const expanded = await expandWithLlm(trimmed)
  return { isConversational: false, searchQuery: expanded, wasExpanded: expanded !== trimmed }
}

function hasRewriteLlm(): boolean {
  return Boolean(process.env.AZURE_AI_API_KEY && (process.env.AZURE_OPENAI_PROJECT_ENDPOINT || process.env.AZURE_AI_ENDPOINT))
}

async function expandWithLlm(query: string): Promise<string> {
  const endpoint = process.env.AZURE_OPENAI_PROJECT_ENDPOINT || process.env.AZURE_AI_ENDPOINT!
  const apiKey = process.env.AZURE_AI_API_KEY!
  const model = process.env.REWRITE_MODEL || 'gpt-5.4-mini'
  const baseURL = endpoint.endsWith('/openai/v1') ? endpoint : `${endpoint}/openai/v1`
  const client = new OpenAI({ baseURL, apiKey, defaultHeaders: { 'api-key': apiKey } })

  const res = await client.chat.completions.create({
    model,
    messages: [
      {
        role: 'system',
        content:
          'Rewrite the short search query into one fuller sentence that preserves its exact meaning and any proper nouns, ' +
          'to improve embedding-search recall. Return ONLY the rewritten query, no explanation.',
      },
      { role: 'user', content: query },
    ],
    max_completion_tokens: 60,
  })

  return res.choices[0].message.content?.trim() || query
}
