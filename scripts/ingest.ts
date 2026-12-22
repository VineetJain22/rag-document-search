/**
 * Corpus-agnostic ingestion: reads every .pptx in a folder, chunks it
 * (one chunk per slide, with deck/section context prepended before
 * embedding — see src/lib/rag/chunking.ts), embeds it, and writes the result
 * to data/local-index.json for the local vector store.
 *
 * Usage:
 *   npx tsx scripts/ingest.ts                  # ingest sample-corpus/
 *   npx tsx scripts/ingest.ts /path/to/pptx-folder
 *
 * Works with real PPTX files from any corpus — nothing here is specific to
 * the sample decks. Point it at a folder of your own .pptx files.
 */
import fs from 'fs/promises'
import path from 'path'
import { extractSlideTexts, deckTitleFromSlides } from '../src/lib/rag/pptx-extract'
import { buildContextualChunks } from '../src/lib/rag/chunking'
import { embed, hasRealEmbeddings } from '../src/lib/rag/embeddings'
import { saveIndex } from '../src/lib/rag/vectorstore'
import type { IndexedChunk } from '../src/lib/rag/types'

async function main() {
  const corpusDir = process.argv[2] || path.join(process.cwd(), 'sample-corpus')
  const files = (await fs.readdir(corpusDir)).filter((f) => f.toLowerCase().endsWith('.pptx'))

  if (files.length === 0) {
    console.error(`No .pptx files found in ${corpusDir}. Run "npx tsx scripts/generate-sample-corpus.ts" first.`)
    process.exit(1)
  }

  console.log(`Ingesting ${files.length} file(s) from ${corpusDir}`)
  console.log(hasRealEmbeddings() ? 'Using Azure AI Foundry embeddings.' : 'No AZURE_AI_API_KEY set — using local hash-embedding fallback (see embeddings.ts).')

  const allChunks: IndexedChunk[] = []

  for (const file of files) {
    const buffer = await fs.readFile(path.join(corpusDir, file))
    const slides = await extractSlideTexts(buffer)
    if (slides.length === 0) {
      console.log(`  ⚠ ${file}: no text extracted, skipping`)
      continue
    }
    const deckTitle = deckTitleFromSlides(slides, file)
    const chunks = buildContextualChunks(file, deckTitle, slides)
    const embeddings = await embed(chunks.map((c) => c.embeddingText))

    chunks.forEach((chunk, i) => allChunks.push({ ...chunk, embedding: embeddings[i] }))
    console.log(`  ✓ ${file} — ${chunks.length} chunk(s) ("${deckTitle}")`)
  }

  await saveIndex(allChunks)
  console.log(`\nIndexed ${allChunks.length} chunk(s) from ${files.length} deck(s) → data/local-index.json`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
