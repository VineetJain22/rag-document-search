# Document Search (RAG)

Part 2 of a 3-part series. Part 1 ([ai-chat-studio](https://github.com/VineetJain22/ai-chat-studio)) is a multi-LLM chat app with no internal data. This repo adds retrieval over a real document corpus on top of it. Part 3 (a multi-step LLM workflow) is coming later.

**Stack:** Next.js 15 (App Router) · TypeScript for live serving · Python (stdlib only) for offline ingestion · Azure AI Foundry (embeddings + generation) · a local vector store, with an optional Azure AI Search backend

---

## The problem

A real deployment of this pattern indexed several hundred PPTX proposal decks so a team could search across them instead of digging through shared drives by filename. This repo rebuilds that pattern against a small, clearly-fictional corpus — the code works on any PPTX corpus, not anything specific to the original use case.

## What it does

The pipeline runs in four stages — **preparing** the corpus, **searching** it, **choosing** what to trust, and **generating** a cited answer:

- **Preparing** (Python): ingests a folder of `.pptx` decks, extracts text per slide, and chunks it with deck/section context attached. Offline and in a different language from the rest of the pipeline on purpose — see "Project structure" and `ARCHITECTURE.md`.
- **Searching:** a query rewriting step filters out conversational queries and expands short ones before retrieval; two search modes — **answer a question** (cited synthesis from the best-matching slides) and **find the right decks** (rank whole documents for "what do we have on X" queries) — both score with **hybrid search** (semantic + keyword), not vector similarity alone.
- **Choosing:** a reranking pass judges actual relevance to the query, not just embedding distance.
- **Generating:** answers cite the exact slide they drew from, and citations are validated against what was actually retrieved — not trusted as free text.

Runs fully offline with zero cloud credentials (deterministic fallbacks at every LLM-dependent step), and upgrades automatically to Azure AI Foundry embeddings + an LLM once configured.

## Learning from real testing

The headline trade-offs, with the real failure mode behind each one — see [`ARCHITECTURE.md`](ARCHITECTURE.md) for the full writeup, structured the same way: Preparing → Searching → Choosing → Generation.

- **Per-slide chunking loses deck-level context.** A slide searched on its own doesn't carry "which deck, which section" — fixed by prepending a short deck/section context string before embedding, while still citing the bare slide text.
- **Every query — including "hi" — ran the full retrieval pipeline.** Wasted work on conversational queries, and short queries underperformed in embedding search — fixed with a query-rewriting step that short-circuits greetings and expands short queries before they're embedded.
- **Pure vector similarity buried the slide with the exact term.** A real example from this corpus: asking about "the engagement and the team" ranked a slide with *no* keyword overlap above the slide that actually says "Estimated engagement: 14 weeks, cross-functional team of 6" — fixed with hybrid scoring (semantic + keyword), not vector distance alone.
- **Flat top-k fails on "what do we have on X" queries.** The right answer is scattered across many slides/decks — fixed with two-stage retrieval: rank at the document level first, then pull each winning deck's best slides.
- **Embedding similarity isn't relevance.** Two decks can share a keyword in unrelated senses — fixed with an LLM-judged rerank pass before generation.
- **Grounded but mis-cited.** A claim can be real but attributed to the wrong slide — fixed by forcing the model to tag claims with an exact, checkable chunk id instead of free-text citations.

A few known limitations were deliberately left undone rather than silently claimed as handled — sparse divider slides, duplicate boilerplate decks, stale re-uploads, and charts/tables losing their content to plain-text extraction. See `ARCHITECTURE.md`'s "What I'd still fix" section for all four, honestly.

## Evaluation

[`EVAL_STRATEGY.md`](EVAL_STRATEGY.md) — **design only, not implemented.** What I'd measure at each layer (retriever, reranker, generator) and, more importantly, which layer to look at first when the system is wrong, rather than tuning the wrong one. Labeled explicitly as design, not results.

## Project structure

Offline ingestion (Python) and live serving (TypeScript) are two separate halves — see `ARCHITECTURE.md` § "Python ingestion, TypeScript serving" for why:

```
scripts/
  ingest.py                      # offline CLI: extract → chunk → embed → index (stdlib only)
  rag_pipeline/
    pptx_extract.py              # per-slide text extraction from .pptx
    chunking.py                  # per-slide chunks, each with a deck/section context prefix
    embeddings.py                # embedding calls, with a deterministic local fallback
    env.py                       # reads .env.local so one env file configures both languages
  generate-sample-corpus.ts      # writes the 6 fictional sample decks (stays TS — demo-data only)
sample-corpus/*.pptx             # fictional sample decks — generated, not real documents
src/
  app/
    api/
      document-search/route.ts  # query rewrite → retrieval → rerank → generation, end to end
      chat/route.ts              # carried over from Part 1 — multi-LLM chat, unrelated to search
    search/page.tsx              # search UI: answer mode + find-decks mode, with citations
  lib/
    rag/
      embeddings.ts              # query-time embedding call, same fallback algorithm as embeddings.py
      vectorstore.ts             # reads data/local-index.json (written by Python), hybrid scoring
      azure-search.ts            # Azure AI Search backend — native hybrid query (query-side only)
      query-rewrite.ts           # greeting short-circuit + short-query expansion
      retrieval.ts               # two-stage retrieval — rank decks, then pull their best slides
      rerank.ts                  # LLM-judged relevance pass over the retrieved set
      generate.ts                # citation-tagged answer generation
      types.ts                   # shared types — documents the JSON contract Python writes to
```

## Running it locally

Needs Node.js and Python 3 (stdlib only — nothing to `pip install`):

```bash
npm install
npm run generate-corpus   # writes 6 fictional sample decks to sample-corpus/
npm run ingest            # runs scripts/ingest.py — chunks + embeds into data/local-index.json
npm run dev
# → http://localhost:3000/search
```

No Azure credentials required for the above — see `.env.local.example` for what each one unlocks (real embeddings, LLM reranking, LLM-generated answers, or querying Azure AI Search instead of the local vector store — querying only, see `ARCHITECTURE.md`'s "What I'd still fix" for the indexing gap).

## How this was built

Same harness practice as Part 1 — see [`CLAUDE.md`](CLAUDE.md) for the agent-onboarding quick reference, [`ARCHITECTURE.md`](ARCHITECTURE.md) for the trade-off log, and [`FEATURE_LIST.json`](FEATURE_LIST.json) for shipped vs. backlog.

---

*This repo is an anonymized, rebuilt-from-scratch extract of a RAG pipeline from a larger internal tool. The chunking/retrieval/reranking/citation design mirrors real production decisions; the corpus, documents, and organization names here are entirely fictional.*
