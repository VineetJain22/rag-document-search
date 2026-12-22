import { readFile } from 'fs/promises'
import path from 'path'
import type { IndexedChunk, ScoredChunk } from './types'
import { cosineSimilarity } from './embeddings'

/**
 * Local, file-backed vector store — the "self-hosted" side of the Azure AI
 * Search vs. self-hosted vector DB trade-off written up in ARCHITECTURE.md.
 *
 * This is a deliberately small implementation (a JSON array + a linear
 * cosine-similarity scan): fine for a demo corpus of a handful of decks,
 * and exactly the kind of thing that stops being fine at the hundreds-of-PPTX
 * scale this project is framed around — which is the actual point being
 * demonstrated here, not a limitation to hide. See ARCHITECTURE.md for why
 * the real deployment uses a managed index instead of scaling this up.
 *
 * Read-only on this side: the file is written by scripts/ingest.py (Python),
 * not by this module — see ARCHITECTURE.md § "Python ingestion, TypeScript
 * serving" for why the write side lives in a different language/process.
 */

const DATA_DIR = path.join(process.cwd(), 'data')
const INDEX_FILE = path.join(DATA_DIR, 'local-index.json')

export async function loadIndex(): Promise<IndexedChunk[]> {
  try {
    const raw = await readFile(INDEX_FILE, 'utf-8')
    return JSON.parse(raw)
  } catch {
    return []
  }
}

/**
 * Hybrid scoring: blend semantic (embedding) similarity with a plain
 * term-overlap keyword score, instead of ranking on vector distance alone.
 * Pure vector search can bury an exact match — a product name, a budget
 * figure, a rare technical term — under chunks that are merely topically
 * similar. Keyword overlap catches the exact term; the embedding score
 * still carries the "similar meaning, different words" cases keyword search
 * can't. See ARCHITECTURE.md § Searching for the worked example.
 *
 * Caveat specific to this demo: without real Azure embeddings configured,
 * `embed()` falls back to a hashed bag-of-words vector (see embeddings.ts),
 * which is already keyword-shaped — so hybrid's marginal lift is muted in
 * fully-offline mode. The blend is structured the same way regardless, so
 * swapping in real embeddings changes nothing except the semantic term's
 * actual meaning.
 */
const SEMANTIC_WEIGHT = 0.7
const KEYWORD_WEIGHT = 0.3

// A real natural-language query ("tell me about the approach for the
// engagement and the team") is mostly function words — without filtering
// them, "the"/"for"/"and" dilute the one or two terms that actually carry
// the query's meaning, and the overlap fraction stops distinguishing
// anything. Same reason BM25 implementations drop stopwords before scoring.
const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'at', 'is', 'are', 'was', 'were',
  'tell', 'me', 'about', 'what', 'who', 'how', 'do', 'does', 'with', 'from', 'that', 'this', 'it',
])

export function keywordOverlapScore(query: string, content: string): number {
  const queryTerms = new Set((query.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => !STOPWORDS.has(t)))
  if (queryTerms.size === 0) return 0
  const contentTerms = new Set(content.toLowerCase().match(/[a-z0-9]+/g) ?? [])
  let matched = 0
  for (const term of queryTerms) if (contentTerms.has(term)) matched += 1
  return matched / queryTerms.size
}

export async function searchLocal(query: string, queryVector: number[], k: number): Promise<ScoredChunk[]> {
  const all = await loadIndex()
  return all
    .map((chunk) => {
      const semantic = cosineSimilarity(queryVector, chunk.embedding)
      const keyword = keywordOverlapScore(query, chunk.content)
      return { ...chunk, score: SEMANTIC_WEIGHT * semantic + KEYWORD_WEIGHT * keyword }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
}
