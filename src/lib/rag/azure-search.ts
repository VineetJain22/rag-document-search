import type { ScoredChunk } from './types'

/**
 * Production retrieval backend — real Azure AI Search REST calls, same
 * resource shape (HNSW vector index, filterable metadata fields) as the
 * production deployment this pattern is based on. This module is only
 * exercised when AZURE_SEARCH_ENDPOINT is configured; otherwise retrieval.ts
 * falls back to the local vector store in vectorstore.ts. See ARCHITECTURE.md
 * for why both exist side by side instead of picking one.
 *
 * Deliberately generic: the production system also layers OData metadata
 * filters (territory/sector/document-type) on top of this, which were specific
 * to that deployment's taxonomy and are dropped here — this demo's corpus
 * doesn't have an equivalent facet set, and bolting one on would be filler,
 * not a real design choice.
 */

export function hasAzureSearch(): boolean {
  return Boolean(process.env.AZURE_SEARCH_ENDPOINT && process.env.AZURE_SEARCH_API_KEY)
}

interface AzureSearchHit {
  id: string
  deckTitle: string
  deckFile: string
  slideNumber: number
  section: string
  content: string
  '@search.score': number
}

/**
 * Hybrid query: setting `search` to the actual query text (BM25 keyword
 * scoring) *and* including `vectorQueries` in the same request, rather than
 * `search: '*'` with vector-only ranking. Azure AI Search fuses the two
 * rankings itself (reciprocal rank fusion) — this is the native equivalent
 * of the blend hand-rolled in vectorstore.ts for the local store, same
 * motivation: an exact keyword match shouldn't lose to a merely-similar
 * chunk. See ARCHITECTURE.md § Searching.
 */
export async function searchAzure(query: string, queryVector: number[], k: number): Promise<ScoredChunk[]> {
  const endpoint = process.env.AZURE_SEARCH_ENDPOINT!
  const apiKey = process.env.AZURE_SEARCH_API_KEY!
  const indexName = process.env.AZURE_SEARCH_INDEX_NAME || 'document-search-demo'

  const res = await fetch(`${endpoint}/indexes/${indexName}/docs/search?api-version=2024-07-01`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
    body: JSON.stringify({
      search: query,
      searchFields: 'content',
      select: 'id,deckTitle,deckFile,slideNumber,section,content',
      vectorQueries: [{ kind: 'vector', vector: queryVector, fields: 'contentVector', k }],
      top: k,
    }),
  })

  if (!res.ok) {
    throw new Error(`Azure AI Search request failed: ${res.status} ${await res.text()}`)
  }

  const data = (await res.json()) as { value: AzureSearchHit[] }
  return data.value.map((hit) => ({
    id: hit.id,
    deckTitle: hit.deckTitle,
    deckFile: hit.deckFile,
    slideNumber: hit.slideNumber,
    section: hit.section,
    content: hit.content,
    embeddingText: hit.content,
    embedding: [],
    score: hit['@search.score'],
  }))
}
