import { NextRequest } from 'next/server'
import { retrieve } from '@/lib/rag/retrieval'
import { rerank } from '@/lib/rag/rerank'
import { generateAnswer } from '@/lib/rag/generate'
import { rewriteQuery, conversationalReply } from '@/lib/rag/query-rewrite'
import type { RankedDeck, ScoredChunk, SearchMode } from '@/lib/rag/types'

export const runtime = 'nodejs'

/** Chunks carry their embedding vector internally for scoring — never serialize it to the client. */
function stripEmbedding<T extends { embedding?: number[] }>(chunk: T): Omit<T, 'embedding'> {
  const { embedding: _embedding, ...rest } = chunk
  return rest
}

export async function POST(req: NextRequest) {
  try {
    const { query, mode = 'answer' } = (await req.json()) as { query: string; mode: SearchMode }

    if (!query?.trim()) {
      return Response.json({ error: 'Query required' }, { status: 400 })
    }

    // Conversational queries and short queries are handled before retrieval
    // even starts — see src/lib/rag/query-rewrite.ts for why.
    const { isConversational, searchQuery, wasExpanded } = await rewriteQuery(query)

    if (isConversational) {
      return Response.json({
        mode: 'answer',
        text: conversationalReply(),
        citations: [],
        unresolvedCitations: [],
        retrievedCount: 0,
        conversational: true,
      })
    }

    const retrieved = await retrieve(searchQuery, mode)

    if (mode === 'find-decks') {
      // Discovery mode: rank at the deck level, but still rerank each deck's
      // kept slides so the LLM-judged relevance signal applies uniformly.
      const decks = retrieved as RankedDeck[]
      const reranked = await Promise.all(
        decks.map(async (deck) => ({ ...deck, topChunks: (await rerank(searchQuery, deck.topChunks)).map(stripEmbedding) }))
      )
      return Response.json({ mode, decks: reranked, rewrittenQuery: wasExpanded ? searchQuery : undefined })
    }

    const chunks = retrieved as ScoredChunk[]
    const ranked = await rerank(searchQuery, chunks)
    const result = await generateAnswer(searchQuery, ranked.slice(0, 6))

    return Response.json({
      mode,
      ...result,
      retrievedCount: chunks.length,
      rewrittenQuery: wasExpanded ? searchQuery : undefined,
    })
  } catch (err) {
    console.error('Document search error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
