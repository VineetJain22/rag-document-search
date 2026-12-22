# Document Search (RAG)

> This is what a coding agent (e.g. Claude Code) reads first when working in this repo. Deep rationale lives in `ARCHITECTURE.md` — read it on demand when a change touches that area, not up front. `FEATURE_LIST.json` tracks what's built, what's backlog, and the trade-off behind each. `EVAL_STRATEGY.md` is design-only — nothing in it is implemented.

## Run locally

```bash
npm install
npm run generate-corpus   # writes 6 fictional sample decks to sample-corpus/
npm run ingest            # chunks + embeds them into data/local-index.json
npm run dev
# → http://localhost:3000/search
```

No Azure credentials needed for the above — every LLM-dependent step has a deterministic offline fallback (see Architecture table below).

---

## Architecture

| Layer | Detail |
|-------|--------|
| Framework | Next.js 15 (App Router), TypeScript — live serving only |
| Ingestion (offline, Python) | `.pptx` → per-slide text (`pptx_extract.py`) → contextual chunks (`chunking.py`) → embeddings → `data/local-index.json`. See ARCHITECTURE.md § "Python ingestion, TypeScript serving" for why the split. |
| Retrieval | Two modes — flat top-k ("answer") and two-stage deck-ranked ("find decks") — see `retrieval.ts` |
| Reranking | LLM-judged relevance pass, falls back to keyword overlap — `rerank.ts` |
| Generation | Citation-tagged synthesis, falls back to verbatim excerpts — `generate.ts` |
| Retrieval backend | Local JSON vector store by default; Azure AI Search if `AZURE_SEARCH_ENDPOINT` is set — see ARCHITECTURE.md |

## Key files

**Offline ingestion (Python, stdlib only — no pip install needed):**
- `scripts/ingest.py` — corpus-agnostic ingestion CLI; point it at any folder of `.pptx` files
- `scripts/rag_pipeline/pptx_extract.py` — slide text extraction (stdlib `zipfile` over the raw `.pptx` zip, no OOXML parser needed)
- `scripts/rag_pipeline/chunking.py` — one chunk per slide, with deck/section context prepended before embedding (the context-loss fix — see ARCHITECTURE.md)
- `scripts/rag_pipeline/embeddings.py` — Azure AI Foundry embeddings, or a deterministic hash-embedding fallback. **Must stay bit-for-bit identical to `embeddings.ts`'s fallback hash** — see ARCHITECTURE.md, this is the one real coupling between the two languages.
- `scripts/rag_pipeline/env.py` — reads `.env.local` so one env file configures both the Python and TypeScript sides

**Live serving (TypeScript):**
- `src/lib/rag/embeddings.ts` — query-time embedding call, same fallback algorithm as the Python side
- `src/lib/rag/query-rewrite.ts` — conversational short-circuit + short-query expansion, before retrieval runs
- `src/lib/rag/vectorstore.ts` — reads `data/local-index.json` (written by Python), hybrid (semantic + keyword) scoring — the self-hosted side of the Azure AI Search trade-off
- `src/lib/rag/azure-search.ts` — production retrieval backend (native hybrid query), only exercised when Azure Search env vars are set — query-side only, see ARCHITECTURE.md
- `src/lib/rag/retrieval.ts` — flat vs. two-stage deck-ranked retrieval
- `src/lib/rag/rerank.ts` — LLM-judged relevance rerank, or keyword-overlap fallback
- `src/lib/rag/generate.ts` — citation-tagged generation + citation validation against what was actually retrieved
- `src/app/api/document-search/route.ts` — ties the pipeline together
- `src/app/search/page.tsx` — the UI (answer mode / find-decks mode, citation chips)
- `scripts/generate-sample-corpus.ts` — builds the fictional demo corpus (stays TypeScript/`pptxgenjs` — it's demo-data generation, not part of the ingestion pipeline itself)

## Adding a new corpus

Point `scripts/ingest.py` at a different folder:

```bash
python3 scripts/ingest.py /path/to/your/pptx-folder
```

Nothing in the chunking/retrieval/rerank/generation pipeline is specific to the sample corpus's content — only `scripts/generate-sample-corpus.ts` is.

## Architectural decisions (summary — see `ARCHITECTURE.md` for the "why")

| Decision | Detail |
|----------|--------|
| One chunk per slide | Slide is the semantic unit; further splitting loses coherence for no benefit |
| Context prepended before embedding, not before display | A citation should quote the bare slide, not the context wrapper added for retrieval |
| Two explicit search modes, not an LLM intent classifier | Deliberate scope cut — keeps the LLM surface area on rerank + citation, the parts this repo is actually about |
| LLM rerank over raw vector distance | Embedding similarity ≠ relevance; this is the step that catches it |
| Structured `[[cite:...]]` tags, validated post-hoc | Free-text citations can't be checked against anything |
| Local vector store + optional Azure AI Search | A genuine trade-off, not a toy version of the "real" backend — see ARCHITECTURE.md |
| Every LLM-dependent step has a deterministic fallback | The pipeline is inspectable and runnable with zero credentials |
| Ingestion in Python, serving in TypeScript | Mirrors the real production split; the only coupling is the index JSON shape and the hash-embedding fallback — see ARCHITECTURE.md |

## Conventions for agents working in this repo

- Keep this file short; push "why" detail to `ARCHITECTURE.md`.
- `EVAL_STRATEGY.md` is design-only — never add content there that implies metrics were actually run, and never remove its "not implemented" framing.
- This repo is a portfolio extract; don't reintroduce organization-specific names, real documents, or credentials when porting logic back in from elsewhere.
- Log new non-trivial work in `FEATURE_LIST.json` (status + rationale/trade-off), same convention as Part 1 (`ai-chat-studio`).
- If you ever touch the hash-embedding fallback in either `scripts/rag_pipeline/embeddings.py` or `src/lib/rag/embeddings.ts`, change both together and re-verify they still agree (same word → same bucket) — see ARCHITECTURE.md § "Python ingestion, TypeScript serving" for why this one function has to match bit-for-bit across languages.
