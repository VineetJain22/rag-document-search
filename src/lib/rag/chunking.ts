import type { Chunk, SlideText } from './types'

/**
 * One chunk per slide — the slide is already the semantic unit of a deck, and
 * splitting it further (e.g. by sentence) buys nothing and loses the layout
 * context that makes a slide make sense. See docs/knowledge-search-setup.md
 * in the original tool: this is a real production choice, not invented for
 * this demo.
 *
 * What's NOT free: a slide searched on its own loses the one piece of context
 * that made it findable in a real deployment — "which deck is this from, and
 * which section of it." A slide that just says "Phase 2: Rollout" means
 * nothing to a vector search unless it carries the deck title and the section
 * it belongs to. That gap showed up in production as a real retrieval miss,
 * not a hypothetical — see ARCHITECTURE.md § Chunking strategy.
 *
 * The fix: embed a deck/section-prefixed string (`embeddingText`), but keep
 * `content` as the bare slide text for citation display — a citation should
 * quote what's actually on the slide, not the context wrapper added for
 * retrieval.
 */

const DIVIDER_MAX_CHARS = 60
const DIVIDER_MAX_LINES = 2

export function buildContextualChunks(deckFile: string, deckTitle: string, slides: SlideText[]): Chunk[] {
  const chunks: Chunk[] = []
  let currentSection = 'Introduction'

  for (const slide of slides) {
    if (isDividerSlide(slide.rawText)) {
      // A section-divider slide updates the running section label but isn't
      // indexed as its own chunk — on its own it's a near-empty vector that
      // either never retrieves or over-matches (see ARCHITECTURE.md's
      // "known limitations" — this one line is the fix for it; see there for
      // the ones left as documented-only).
      currentSection = slide.rawText.trim()
      continue
    }

    const content = slide.rawText.trim()
    const embeddingText = [
      `Presentation: ${deckTitle}`,
      `Section: ${currentSection}`,
      `Slide ${slide.slideNumber}:`,
      content,
    ].join('\n')

    chunks.push({
      id: `${deckFile}#${slide.slideNumber}`,
      deckTitle,
      deckFile,
      slideNumber: slide.slideNumber,
      section: currentSection,
      content,
      embeddingText,
    })
  }

  return chunks
}

function isDividerSlide(rawText: string): boolean {
  const text = rawText.trim()
  const lines = text.split('\n').filter((l) => l.trim().length > 0)
  return text.length > 0 && text.length <= DIVIDER_MAX_CHARS && lines.length <= DIVIDER_MAX_LINES
}
