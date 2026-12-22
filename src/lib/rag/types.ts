// Shared types for the document-search (RAG) pipeline.

export interface SlideText {
  slideNumber: number
  rawText: string
}

export interface Chunk {
  id: string
  deckTitle: string
  deckFile: string
  slideNumber: number
  section: string
  /** Raw slide text — what gets shown to the user and cited. */
  content: string
  /** Deck/section-prefixed text — what actually gets embedded. See ARCHITECTURE.md "Chunking strategy". */
  embeddingText: string
}

export interface IndexedChunk extends Chunk {
  embedding: number[]
}

export interface ScoredChunk extends IndexedChunk {
  score: number
}

export interface RankedDeck {
  deckTitle: string
  deckFile: string
  matchCount: number
  totalScore: number
  topChunks: ScoredChunk[]
}

export type SearchMode = 'answer' | 'find-decks'

export interface Citation {
  chunkId: string
  deckTitle: string
  deckFile: string
  slideNumber: number
}

export interface GenerationResult {
  text: string
  citations: Citation[]
  /** Citation ids the model referenced that didn't match any retrieved chunk — see generate.ts. */
  unresolvedCitations: string[]
}
