# Architecture & Decisions

Deeper rationale behind the choices in this repo — what was traded for what, and why. See [`README.md`](README.md) for the overview and [`CLAUDE.md`](CLAUDE.md) for the agent-facing quick reference.

Structured as the pipeline actually runs: **Preparing** the corpus → **Searching** it → **Choosing** what to trust → **Generation** of the answer.

## Preparing — chunking strategy

One chunk per slide. A slide is already the semantic unit of a deck — splitting it further (by sentence, by fixed token window) buys nothing and discards the layout/grouping that made the content coherent in the first place. This matches the real production choice this pattern is based on, not something invented for the demo.

**What broke:** a slide searched in isolation loses the one thing that made it findable — which deck it's from, and which section of that deck it belongs to. A slide that just says "Phase 2: Rollout" means almost nothing to a vector search on its own. That's a real retrieval miss, not a hypothetical.

**The fix** ([`scripts/rag_pipeline/chunking.py`](scripts/rag_pipeline/chunking.py)): track a running "current section" as slides are processed in order — a short divider slide (e.g. "Module Design") updates the section label but isn't indexed as its own chunk — and prepend `Presentation: {deck title}\nSection: {section}\nSlide N:` to each slide's text *before embedding it*. The chunk's `content` field (what gets displayed and cited) stays the bare slide text — a citation should quote what's actually on the slide, not the context wrapper added purely to help retrieval find it.

**Trade-off:** the section-tracking is a heuristic (divider = short text, ≤2 lines), not a structural reading of the deck's outline — a deck that doesn't use divider slides at all gets no section signal, just the deck title repeated on every chunk. Good enough for most real decks; a more robust version would read the deck's actual slide-master/outline structure where one exists.

## Python ingestion, TypeScript serving

The pipeline is split across two languages at one specific seam. Everything offline — PPTX extraction ([`scripts/rag_pipeline/pptx_extract.py`](scripts/rag_pipeline/pptx_extract.py)), chunking ([`scripts/rag_pipeline/chunking.py`](scripts/rag_pipeline/chunking.py)), embedding generation, and writing `data/local-index.json` — is Python, run as a one-off batch script (`scripts/ingest.py`). Everything online — the live Next.js API route, query rewriting, retrieval, hybrid scoring, reranking, citation-tagged generation — is TypeScript, running inside the request handler.

This isn't an arbitrary split or a readability accommodation. It mirrors the actual production system this pattern is based on, which already draws the line here: a Python ingestion script (`scripts/ingest.py`, batch, run on a schedule or on demand) feeding a TypeScript web app that only ever queries the result. It's also a common, defensible production boundary on its own merits — offline data/ML tooling and an online serving layer don't have to share a language just because they share a pipeline, and keeping them separate means the ingestion side can be re-run, scaled, or swapped out (a different language, a scheduled job, a different host) without touching the request-serving code at all.

The two sides never share a process or a function call — they share a contract: the JSON shape of an indexed chunk (`id`, `deckTitle`, `deckFile`, `slideNumber`, `section`, `content`, `embeddingText`, `embedding`), written by Python and read by [`src/lib/rag/vectorstore.ts`](src/lib/rag/vectorstore.ts). `src/lib/rag/types.ts` documents that shape for the TypeScript side; nothing enforces it across the language boundary beyond both sides agreeing to it.

**The one real risk this split introduces:** the offline hash-embedding fallback (used by both sides whenever no `AZURE_AI_API_KEY` is configured — see `embeddings.ts` and `rag_pipeline/embeddings.py`) has to produce *bit-for-bit identical* vectors in both languages, or the whole thing silently breaks. If Python's ingest-time hash and TypeScript's query-time hash ever diverged, a word would land in a different bucket on each side, and the "semantic" half of hybrid scoring would quietly turn into noise — while still looking like it works, since nothing would error. This isn't hypothetical: it's the reason `rag_pipeline/embeddings.py`'s FNV-1a implementation is commented as needing to match `embeddings.ts`'s exactly, and it was verified (not assumed) against matching Node/Python runs before relying on it, then re-verified end-to-end — ingest with Python, query with the live TypeScript server — against the same hybrid-search worked example below. That's the actual cost of splitting a pipeline across languages: one narrow seam has to be kept in sync by hand, and it's worth naming exactly where that seam is rather than leaving it as an invisible footgun for whoever touches either side next.

## Searching — query rewriting, then two retrieval modes, then hybrid scoring

### Query rewriting: two fixes learned from watching real queries, not designed upfront

Every query was originally sent through the full embed → retrieve → rerank path, which is the wrong amount of work for at least two common cases:

- **Conversational queries** ("hi", "thanks") have no document to retrieve for — running them through retrieval wastes a round trip and sometimes forces an irrelevant "best match" out of slides that have nothing to do with the greeting.
- **Short queries** (3–4 words, e.g. "sustainability plan Meridian") underperform in embedding search compared to a full sentence, because there's less context for the model to match against.

**The fix** ([`src/lib/rag/query-rewrite.ts`](src/lib/rag/query-rewrite.ts)): detect conversational queries with a small pattern match and short-circuit before any retrieval runs at all; for a genuinely short query, expand it into a fuller sentence via the same LLM used elsewhere in the pipeline, before it's embedded.

**Trade-off:** without a configured LLM, expansion is a deliberate no-op, not a heuristic guess — rewriting a query without a model risks distorting what the user actually meant, which is worse than not expanding it. Conversational detection doesn't need a model either way, so that half of the fix works in every mode.

### Retrieval — two modes, not one

Standard flat top-k search optimizes for "which individual chunks score highest," which is the wrong question for a "what do we have on X" query — the right answer there is "which whole document is most relevant," and a document can win that without having any single standout chunk.

**The fix** ([`src/lib/rag/retrieval.ts`](src/lib/rag/retrieval.ts)): a "find decks" mode retrieves a wide net (k=30), groups the results by deck, ranks decks by aggregate score, and keeps each winning deck's top few slides — not just its single best match, so supporting detail comes through alongside the headline hit. A separate "answer a question" mode stays flat top-k, because there the goal really is "the best individual chunks, wherever they're from."

**Trade-off, stated plainly:** the mode is an explicit UI toggle here, not an LLM intent classifier. The production version this is based on classifies "does the user want a document list or an answer" with an LLM call per query — genuinely useful, because users don't phrase queries in terms of system modes. Dropping that classifier here was a deliberate scoping call to keep this demo's LLM surface area focused on the steps that are actually new in this repo (query rewriting, rerank, citation) instead of re-deriving intent parsing that isn't the point being demonstrated.

### Hybrid search — semantic similarity alone misses exact terms

Pure vector search ranks on "how similar is the meaning," which can bury a chunk that contains the *exact* term the user cares about — a company name, a budget figure, a technical term — under chunks that are merely topically adjacent.

**A real example from this corpus** — query: *"tell me about the approach for the engagement and the team"*. Pure embedding similarity ranks **Northwind Retail — slide 8** ("Phase 3: Predictive restocking model trained on 18 months of pilot data") as the #1 result — a coincidental match on common sentence structure, with zero actual keyword overlap. The slide that's actually about engagement scope and team size — **Northwind Retail — slide 10** ("Estimated engagement: 14 weeks, cross-functional team of 6. Budget range: $480K–$620K...") — doesn't even make the pure-semantic top 4. Blending in a keyword-overlap score correctly promotes slide 10 to #1.

**The fix** ([`src/lib/rag/vectorstore.ts`](src/lib/rag/vectorstore.ts)): score each candidate as `0.7 × cosine similarity + 0.3 × keyword overlap` (stopwords filtered out of the query first — without that, filler words like "the"/"for"/"and" dilute the one or two terms that actually carry the query's meaning). The Azure AI Search backend ([`src/lib/rag/azure-search.ts`](src/lib/rag/azure-search.ts)) does the same thing natively: passing the real query text as `search` alongside `vectorQueries` in one request lets the service fuse BM25 and vector rankings itself, instead of `search: '*'` (vector-only).

**Trade-off:** the 0.7/0.3 weighting is a fixed constant, not tuned against a labeled query set — reasonable as a default, but exactly the kind of number an eval harness should calibrate once one exists (see `EVAL_STRATEGY.md`). Also worth naming honestly: in this repo's offline fallback mode, `embed()` produces a hashed bag-of-words vector (see `embeddings.ts`), which is already keyword-shaped — so the semantic/keyword distinction is muted without real Azure embeddings configured. The example above still holds because the hash fallback's collisions on common words are exactly the kind of noise hybrid scoring is designed to correct for; the effect gets stronger, not weaker, with real dense embeddings.

## Choosing — reranking on judged relevance, not vector distance

Embedding similarity measures "these texts use similar words," which is not the same thing as "this chunk actually answers the query." Two decks can both score high against "Singapore" — one because it's about opening a Singapore office, the other because a conference happened to be held there. Cosine distance can't tell those apart; it has no notion of what the query is actually asking.

**The fix** ([`src/lib/rag/rerank.ts`](src/lib/rag/rerank.ts)): a cheap LLM pass scores each retrieved chunk against the query's actual intent (0–10), and results are re-sorted by that score instead of the original vector distance.

**Trade-off:** this is an extra LLM call per query, on top of embedding + generation — real latency and cost added specifically to fix a precision problem vector search can't fix on its own. Worth it here because the alternative (shipping obviously-wrong top results) is worse than the extra round trip. Without a configured LLM, this repo falls back to keyword-overlap scoring — honestly weaker, and explicitly documented as such in the code rather than presented as equivalent.

## Generation — structured citation, not free text

A RAG answer can be "grounded" in the technical sense (the model was given real retrieved content) and still cite the wrong thing — attributing a true claim to the wrong slide, or stating something fluently with no retrieved chunk behind it at all. Free-text citations ("see slide 4") can't be checked against anything once the model has written them.

**The fix** ([`src/lib/rag/generate.ts`](src/lib/rag/generate.ts)): the generation prompt requires every claim to end with an exact `[[cite:deckFile#slideNumber]]` tag copied from the retrieved context, not invented. The response is parsed and every citation tag is checked against the chunk ids actually retrieved for that query — a tag that doesn't match anything retrieved is dropped into `unresolvedCitations` and surfaced as a flag, never silently rendered as if it were grounded.

**Trade-off:** this catches "cites something that wasn't retrieved" but not "cites a real retrieved chunk that doesn't actually support the claim" — that second failure mode needs a human or an LLM-judge groundedness check reading the claim against the cited chunk's actual content, which is design-only here; see `EVAL_STRATEGY.md`.

## Azure AI Search vs. a self-hosted vector store

Two retrieval backends exist side by side in this repo, chosen automatically by whether `AZURE_SEARCH_ENDPOINT` is set:

- [`src/lib/rag/azure-search.ts`](src/lib/rag/azure-search.ts) — real Azure AI Search REST calls, same resource shape as the production deployment this pattern is based on (managed HNSW vector index, native hybrid query support, handles hundreds of thousands of chunks without the app managing an index itself). **Query-side only** — see "What I'd still fix" below.
- [`src/lib/rag/vectorstore.ts`](src/lib/rag/vectorstore.ts) — a JSON file + a linear scan with hand-rolled hybrid scoring, used automatically when no Azure Search credentials are configured.

The local store is not a smaller version of the "real" solution — it's a genuine trade-off demonstration. It's the right choice at demo scale (a handful of decks, zero infrastructure to stand up) and the *wrong* choice at the scale this project is actually framed around (hundreds of PPTX files): a linear scan over every chunk on every query stops being fine well before that, and a managed index with real ANN search, built-in redundancy, and no server for this app to operate becomes worth its cost. Showing both, with the switch controlled by configuration rather than a code fork, is the point — not picking one and hiding that a decision was made.

## Offline-by-default, not offline-only

Every LLM-dependent step (embeddings, query rewriting, rerank, generation) has a documented, deterministic fallback so the whole pipeline runs with zero cloud credentials — a hash-based pseudo-embedding, a no-op query rewrite, keyword-overlap reranking, and verbatim-excerpt "generation." None of these are presented as equivalent to the real thing; each fallback's code comment says exactly what it can't catch. The purpose is narrow: let a visitor clone this, run two scripts, and see the actual chunking/retrieval/reranking/citation *mechanism* work end-to-end before deciding whether to plug in real Azure credentials.

## What I'd still fix

Known limitations, left honestly as limitations rather than implied to be handled:

- **Sparse divider slides can still leak through as near-generic vectors** in decks whose "divider" heuristic doesn't trigger cleanly (e.g. a one-line slide that isn't actually a section break) — they either never retrieve or over-match on a generic query. Fix: a stricter structural signal (slide layout type from the deck XML) instead of a text-length heuristic.
- **Duplicate boilerplate decks aren't deduplicated.** A template cover deck like `northwind-retail-template-cover.pptx` in the sample corpus is exactly this case at small scale — at hundreds of real decks, dozens of near-identical template slides would crowd out genuinely relevant results. Fix: near-duplicate detection via embedding clustering at ingest time, excluding or down-weighting template content.
- **No versioning.** Re-ingesting an updated deck doesn't purge the old chunks for that file first, so a stale and a current version of the same deck can both surface with no way to tell which is current. Fix: version/supersede logic keyed on filename + ingestion timestamp.
- **Charts and tables lose their actual content.** Slide text extraction (`scripts/rag_pipeline/pptx_extract.py`) only pulls `<a:t>` text runs — the number inside a bar chart or a table cell rendered as a graphic object never makes it into the indexed text at all. Fix: a vision-model summarization pass over slide images at ingest time, feeding chart/table content into the chunk alongside the extracted text.
- **The 0.7/0.3 hybrid weighting is a guess, not a calibrated number.** It reads as reasonable and the worked example above confirms the mechanism works; a real tuning pass needs a labeled query set, which is design-only for now (see `EVAL_STRATEGY.md`).
- **`azure-search.ts` is query-side only — there's no indexing path.** `scripts/ingest.py` only ever writes to the local JSON store; nothing in this repo pushes chunks into an Azure AI Search index. Configuring `AZURE_SEARCH_ENDPOINT`/`AZURE_SEARCH_API_KEY` routes every query through `searchAzure()`, but it assumes an index already exists elsewhere with the matching schema (`id`, `deckTitle`, `deckFile`, `slideNumber`, `section`, `content`, `contentVector`). A real deployment would need its own indexer (or an extended `ingest.py`) to populate that index — deliberately not built here, since it adds infrastructure plumbing without teaching anything new about the retrieval pattern itself.

See [`FEATURE_LIST.json`](FEATURE_LIST.json) for these tracked as structured backlog.
