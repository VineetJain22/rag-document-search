import type { RankedDeck, ScoredChunk, SearchMode } from './types'
import { embed } from './embeddings'
import { searchLocal } from './vectorstore'
import { hasAzureSearch, searchAzure } from './azure-search'

/**
 * Two retrieval shapes, chosen by an explicit UI toggle rather than an LLM
 * intent classifier (the original tool classifies "does the user want a
 * document list or an answer" with an LLM call — see that app's
 * docs/rag-pipeline.md). This demo trades that nuance away on purpose: it
 * keeps the LLM surface area focused on the two steps that are actually new
 * here — rerank and citation — instead of re-deriving intent parsing. Worth
 * saying out loud in an interview as a scoping call, not an oversight.
 */

const FLAT_K = 8
const WIDE_K = 30
const TOP_DECKS = 5
const CHUNKS_PER_DECK = 4

export async function retrieve(query: string, mode: SearchMode): Promise<ScoredChunk[] | RankedDeck[]> {
  const [queryVector] = await embed([query])
  const k = mode === 'find-decks' ? WIDE_K : FLAT_K

  const rawChunks = hasAzureSearch() ? await searchAzure(query, queryVector, k) : await searchLocal(query, queryVector, k)

  if (mode === 'answer') {
    return rawChunks
  }

  return rankByDeck(rawChunks)
}

/**
 * Flat top-k fails for "find the right decks" queries: a single deck whose
 * content is wall-to-wall relevant loses to a dozen other decks that each
 * mention the topic once in an intro slide, because flat ranking only sees
 * individual chunks, never "how much of this deck is actually about this."
 *
 * Fix: group retrieved chunks by deck, rank decks by aggregate score, then
 * keep each winning deck's best few slides — not just its single best slide,
 * so a deck's supporting detail (not only its headline match) comes through.
 */
function rankByDeck(chunks: ScoredChunk[]): RankedDeck[] {
  const byDeck = new Map<string, RankedDeck>()

  for (const chunk of chunks) {
    let deck = byDeck.get(chunk.deckFile)
    if (!deck) {
      deck = { deckTitle: chunk.deckTitle, deckFile: chunk.deckFile, matchCount: 0, totalScore: 0, topChunks: [] }
      byDeck.set(chunk.deckFile, deck)
    }
    deck.matchCount += 1
    deck.totalScore += chunk.score
    deck.topChunks.push(chunk)
  }

  const ranked = [...byDeck.values()].sort((a, b) => b.totalScore - a.totalScore).slice(0, TOP_DECKS)
  for (const deck of ranked) {
    deck.topChunks = deck.topChunks.sort((a, b) => b.score - a.score).slice(0, CHUNKS_PER_DECK)
  }
  return ranked
}
