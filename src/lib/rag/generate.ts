import OpenAI from 'openai'
import type { Citation, GenerationResult, ScoredChunk } from './types'

/**
 * "Grounded but mis-cited" is a real RAG failure mode that's easy to miss in
 * a demo: the model's claim IS supported by a retrieved chunk, but it cites
 * the wrong slide — or states something confidently with no retrieved chunk
 * behind it at all, despite the system technically being "RAG." Free-text
 * citations ("Slide 4", "according to the deck") can't be checked against
 * anything; a structured citation can.
 *
 * Fix here: the model is asked to tag every claim with the exact chunk id it
 * drew from (`[[cite:deckFile#slideNumber]]`), and the response is validated
 * against the ids actually retrieved — anything else is dropped into
 * `unresolvedCitations` instead of silently rendered as if it were grounded.
 * See ARCHITECTURE.md § Citation & generation.
 */

const CITE_PATTERN = /\[\[cite:([^\]]+)\]\]/g

export async function generateAnswer(query: string, chunks: ScoredChunk[]): Promise<GenerationResult> {
  if (!hasGenerationLlm()) {
    return templateAnswer(query, chunks)
  }

  const endpoint = process.env.AZURE_OPENAI_PROJECT_ENDPOINT || process.env.AZURE_AI_ENDPOINT!
  const apiKey = process.env.AZURE_AI_API_KEY!
  const model = process.env.GENERATION_MODEL || 'gpt-5.4-mini'
  const baseURL = endpoint.endsWith('/openai/v1') ? endpoint : `${endpoint}/openai/v1`
  const client = new OpenAI({ baseURL, apiKey, defaultHeaders: { 'api-key': apiKey } })

  const context = chunks.map((c) => `[[cite:${c.id}]] (${c.deckTitle} — slide ${c.slideNumber})\n${c.content}`).join('\n\n---\n\n')

  const res = await client.chat.completions.create({
    model,
    messages: [
      {
        role: 'system',
        content:
          'Answer the question using only the slide excerpts below. ' +
          'Every factual claim must end with the exact [[cite:...]] tag of the slide it came from — ' +
          'copy the tag verbatim, do not invent one. If the excerpts do not support an answer, say so.\n\n' +
          `Slide excerpts:\n${context}`,
      },
      { role: 'user', content: query },
    ],
    max_completion_tokens: 600,
  })

  const text = res.choices[0].message.content ?? ''
  return resolveCitations(text, chunks)
}

function hasGenerationLlm(): boolean {
  return Boolean(process.env.AZURE_AI_API_KEY && (process.env.AZURE_OPENAI_PROJECT_ENDPOINT || process.env.AZURE_AI_ENDPOINT))
}

function resolveCitations(text: string, chunks: ScoredChunk[]): GenerationResult {
  const byId = new Map(chunks.map((c) => [c.id, c]))
  const citations: Citation[] = []
  const unresolvedCitations: string[] = []
  const seen = new Set<string>()

  for (const match of text.matchAll(CITE_PATTERN)) {
    const id = match[1].trim()
    if (seen.has(id)) continue
    seen.add(id)
    const chunk = byId.get(id)
    if (chunk) {
      citations.push({ chunkId: chunk.id, deckTitle: chunk.deckTitle, deckFile: chunk.deckFile, slideNumber: chunk.slideNumber })
    } else {
      unresolvedCitations.push(id)
    }
  }

  const displayText = text.replace(CITE_PATTERN, '').replace(/ {2,}/g, ' ').trim()
  return { text: displayText, citations, unresolvedCitations }
}

/** No LLM configured — can't generate or judge citations, so return the retrieved excerpts verbatim. */
function templateAnswer(query: string, chunks: ScoredChunk[]): GenerationResult {
  if (chunks.length === 0) {
    return { text: `No indexed slides matched "${query}".`, citations: [], unresolvedCitations: [] }
  }
  const citations = chunks.map((c) => ({ chunkId: c.id, deckTitle: c.deckTitle, deckFile: c.deckFile, slideNumber: c.slideNumber }))
  const text =
    `No generation model configured — showing the top retrieved slides verbatim instead of a synthesized answer ` +
    `for "${query}":\n\n` +
    chunks.map((c) => `${c.deckTitle} (slide ${c.slideNumber}): ${c.content.slice(0, 200)}`).join('\n\n')
  return { text, citations, unresolvedCitations: [] }
}
