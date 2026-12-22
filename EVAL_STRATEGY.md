# Evaluation Strategy — Design Only, Not Implemented

**Nothing on this page has been run.** There is no eval harness, no gold dataset, and no measured numbers in this repo. This document is a design exercise — what I would build to evaluate this pipeline, and the order I'd build it in — written to be honest about that distinction, not to imply otherwise. (Same convention used in the original tool this is based on: design-only work is labeled as design-only, dated, and never blended with what's actually shipped — see that project's own pending-work log.)

## Why a design doc, not a benchmark number

A RAG pipeline has at least three places something can go wrong — retrieval, reranking, generation — and they fail independently. The useful skill isn't "compute a metric"; it's knowing *which layer to look at first* when the final answer is bad, so you don't spend an afternoon tuning a prompt when the actual problem is that the right slide was never retrieved.

## Per-layer metrics

| Layer | What "quality" means | How I'd measure it |
|-------|----------------------|---------------------|
| **Retriever** | The right slide(s) are in the candidate set at all | Recall@k / Precision@k against a labeled query set; a self-retrieval sanity check needs no labels — synthesize a query from a known slide's content and confirm the pipeline retrieves that slide back |
| **Reranker** | The best candidates end up near the top, not just present somewhere in the candidate set | Correlation between the reranker's relevance score and a human relevance judgment on the same (query, chunk) pairs — not a standalone score; reranker quality only means something relative to retrieval quality |
| **Generator / citation** | The answer is accurate, and every citation actually supports its claim | Citation-id validity (already implemented — see `generate.ts`'s `unresolvedCitations`) as a first-pass cheap check; a groundedness check (does the cited chunk's text actually support the claim) as the real test, via an LLM judge calibrated against human ratings before being trusted as a regression gate |

## Diagnosing a bad answer — which layer to check first

The order matters more than any individual metric:

1. **Check retrieval first.** Did the retrieved set even contain the right slide? If not, nothing downstream — reranking, prompting, model choice — can fix it. This is the cheapest check and the most common actual cause.
2. **Check reranking second.** If the right slide was retrieved but ranked low (outside what got passed to generation), the problem is relevance judgment, not retrieval coverage.
3. **Check generation last.** Only once the right slide reliably reaches the model is it meaningful to evaluate whether the model used it correctly — citing it accurately, not contradicting it, not ignoring it in favor of a worse slide that happened to rank higher.

Skipping straight to "the answer was wrong, let's improve the prompt" without this ordering is the single most common mistake I'd guard against — it's easy to spend effort tuning a layer that was never the actual point of failure.

## What I'd build first, if given a week

1. **Self-retrieval sanity check** (step 1 above) — zero labeling cost, catches whether retrieval is fundamentally working at all, before anything else is worth measuring.
2. **Citation-id validity logging in production** — already implemented as a code-level check (`unresolvedCitations`); the design-only part is turning that into a tracked rate over real queries, not just a per-request flag.
3. **A small human-labeled query set** (20–30 queries against the sample corpus, or a real corpus once there is one) to calibrate an LLM judge before trusting it for anything beyond a smoke test — an unvalidated LLM judge is a confident-sounding number, not evidence.

## What's deliberately out of scope here

Full LLM-judge-based scoring across all three layers, run continuously as a regression gate, is the end state — and explicitly the *last* thing to build, not the first. Shipping an impressive-sounding automated score before it's been checked against human judgment would be worse than not having one.
