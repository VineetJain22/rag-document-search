import OpenAI from 'openai'

/**
 * Embeddings come from the same Azure AI Foundry resource as the chat models
 * in Part 1 (ai-chat-studio) — one endpoint/key surface, not a separate
 * vendor integration. See ARCHITECTURE.md for why Foundry is the hosting
 * layer here, same as the rest of this series.
 *
 * Fallback: with no AZURE_AI_API_KEY configured, embed() uses a deterministic
 * hashed bag-of-words vector instead of calling a real embedding model. It is
 * NOT semantically meaningful beyond exact/overlapping-keyword matches — it
 * exists so `npm run dev` + the sample corpus works end-to-end with zero
 * Azure credentials, to demonstrate the chunking/retrieval/rerank/citation
 * *pipeline*. Swap in a real AZURE_AI_API_KEY to see real retrieval quality.
 */

const EMBEDDING_DIMS = 256

export function hasRealEmbeddings(): boolean {
  return Boolean(process.env.AZURE_AI_API_KEY && process.env.AZURE_AI_ENDPOINT)
}

export async function embed(texts: string[]): Promise<number[][]> {
  if (!hasRealEmbeddings()) {
    return texts.map(hashEmbedding)
  }

  const endpoint = process.env.AZURE_AI_ENDPOINT!
  const apiKey = process.env.AZURE_AI_API_KEY!
  const deployment = process.env.AZURE_EMBEDDING_DEPLOYMENT || 'text-embedding-3-small'

  const client = new OpenAI({
    baseURL: `${endpoint}/openai/v1`,
    apiKey,
    defaultHeaders: { 'api-key': apiKey },
  })

  const res = await client.embeddings.create({ input: texts, model: deployment })
  return res.data.map((d) => d.embedding)
}

/** Deterministic, dependency-free pseudo-embedding for offline/demo use only. */
function hashEmbedding(text: string): number[] {
  const vec = new Array(EMBEDDING_DIMS).fill(0)
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? []
  for (const word of words) {
    const bucket = hashString(word) % EMBEDDING_DIMS
    vec[bucket] += 1
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1
  return vec.map((v) => v / norm)
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i]
  return dot // both vectors are already L2-normalized above
}
