import OpenAI from 'openai'
import type { ScoredChunk } from './types'

/**
 * Embedding similarity measures "these texts use similar words," not "this
 * chunk actually answers the query" — two decks can both score high on
 * "Singapore" while one is about a conference venue and the other is about
 * market entry. A reranking pass that judges relevance against the query's
 * actual intent, rather than vector distance, is where that gets caught.
 * See ARCHITECTURE.md § Reranking for the full trade-off.
 *
 * Fallback without a configured LLM: keyword-overlap scoring. It's a real,
 * honest downgrade — it will NOT catch the "same word, different meaning"
 * case above, which is the entire reason the LLM step exists. The fallback
 * exists purely so the pipeline runs end-to-end with zero credentials; it is
 * not presented as equivalent to the LLM rerank.
 */

export async function rerank(query: string, candidates: ScoredChunk[]): Promise<ScoredChunk[]> {
  if (candidates.length === 0) return candidates

  if (!hasRerankLlm()) {
    return keywordOverlapRerank(query, candidates)
  }

  const endpoint = process.env.AZURE_OPENAI_PROJECT_ENDPOINT || process.env.AZURE_AI_ENDPOINT!
  const apiKey = process.env.AZURE_AI_API_KEY!
  const model = process.env.RERANK_MODEL || 'gpt-5.4-mini'
  const baseURL = endpoint.endsWith('/openai/v1') ? endpoint : `${endpoint}/openai/v1`

  const client = new OpenAI({ baseURL, apiKey, defaultHeaders: { 'api-key': apiKey } })

  const listing = candidates
    .map((c, i) => `[${i}] (${c.deckTitle} — slide ${c.slideNumber})\n${c.content.slice(0, 500)}`)
    .join('\n\n')

  const res = await client.chat.completions.create({
    model,
    messages: [
      {
        role: 'system',
        content:
          'Score how well each numbered slide excerpt answers the user query, 0-10. ' +
          'A high embedding-similarity score does not mean relevant — judge actual relevance to the query\'s intent. ' +
          'Return ONLY a JSON array of {"index": number, "score": number}, one entry per excerpt, no extra text.',
      },
      { role: 'user', content: `Query: ${query}\n\nExcerpts:\n${listing}` },
    ],
    max_completion_tokens: 400,
  })

  try {
    const scores = JSON.parse(res.choices[0].message.content ?? '[]') as Array<{ index: number; score: number }>
    const byIndex = new Map(scores.map((s) => [s.index, s.score]))
    return candidates
      .map((c, i) => ({ ...c, score: byIndex.get(i) ?? c.score }))
      .sort((a, b) => b.score - a.score)
  } catch {
    // Malformed judge output — fall back rather than fail the request.
    return keywordOverlapRerank(query, candidates)
  }
}

function hasRerankLlm(): boolean {
  return Boolean(process.env.AZURE_AI_API_KEY && (process.env.AZURE_OPENAI_PROJECT_ENDPOINT || process.env.AZURE_AI_ENDPOINT))
}

function keywordOverlapRerank(query: string, candidates: ScoredChunk[]): ScoredChunk[] {
  const queryWords = new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? [])
  return candidates
    .map((c) => {
      const words = c.content.toLowerCase().match(/[a-z0-9]+/g) ?? []
      const overlap = words.filter((w) => queryWords.has(w)).length
      return { ...c, score: overlap }
    })
    .sort((a, b) => b.score - a.score)
}
