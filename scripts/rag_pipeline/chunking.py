"""
One chunk per slide — the slide is already the semantic unit of a deck, and
splitting it further (e.g. by sentence) buys nothing and loses the layout
context that makes a slide make sense. A real production choice, not
invented for this demo.

What's NOT free: a slide searched on its own loses the one piece of context
that made it findable in a real deployment — "which deck is this from, and
which section of it." A slide that just says "Phase 2: Rollout" means
nothing to a vector search unless it carries the deck title and the section
it belongs to. That gap showed up in production as a real retrieval miss,
not a hypothetical — see ARCHITECTURE.md § Chunking strategy.

The fix: embed a deck/section-prefixed string (`embeddingText`), but keep
`content` as the bare slide text for citation display — a citation should
quote what's actually on the slide, not the context wrapper added for
retrieval.
"""

from .pptx_extract import SlideText

DIVIDER_MAX_CHARS = 60
DIVIDER_MAX_LINES = 2


def _is_divider_slide(raw_text: str) -> bool:
    text = raw_text.strip()
    lines = [line for line in text.split("\n") if line.strip()]
    return bool(text) and len(text) <= DIVIDER_MAX_CHARS and len(lines) <= DIVIDER_MAX_LINES


def build_contextual_chunks(deck_file: str, deck_title: str, slides: list[SlideText]) -> list[dict]:
    """Returns dicts with the exact camelCase keys IndexedChunk expects on the
    TypeScript side (data/local-index.json is read by src/lib/rag/vectorstore.ts)."""
    chunks: list[dict] = []
    current_section = "Introduction"

    for slide in slides:
        if _is_divider_slide(slide.raw_text):
            # A section-divider slide updates the running section label but
            # isn't indexed as its own chunk — on its own it's a near-empty
            # vector that either never retrieves or over-matches. See
            # ARCHITECTURE.md's "known limitations" for the divider cases
            # this heuristic still misses.
            current_section = slide.raw_text.strip()
            continue

        content = slide.raw_text.strip()
        embedding_text = "\n".join([
            f"Presentation: {deck_title}",
            f"Section: {current_section}",
            f"Slide {slide.slide_number}:",
            content,
        ])

        chunks.append({
            "id": f"{deck_file}#{slide.slide_number}",
            "deckTitle": deck_title,
            "deckFile": deck_file,
            "slideNumber": slide.slide_number,
            "section": current_section,
            "content": content,
            "embeddingText": embedding_text,
        })

    return chunks
