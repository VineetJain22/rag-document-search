#!/usr/bin/env python3
"""
Corpus-agnostic ingestion: reads every .pptx in a folder, chunks it (one
chunk per slide, with deck/section context prepended before embedding — see
rag_pipeline/chunking.py), embeds it, and writes the result to
data/local-index.json for the local vector store (read by
src/lib/rag/vectorstore.ts on the TypeScript/live-serving side).

Usage:
    python3 scripts/ingest.py                  # ingest sample-corpus/
    python3 scripts/ingest.py /path/to/pptx-folder

Works with real PPTX files from any corpus — nothing here is specific to
the sample decks. Point it at a folder of your own .pptx files.

Stdlib only. No pip install needed — see ARCHITECTURE.md for why the
offline pipeline is written this way.
"""

import json
import os
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from rag_pipeline.env import load_env_local  # noqa: E402
from rag_pipeline.pptx_extract import extract_slide_texts, deck_title_from_slides  # noqa: E402
from rag_pipeline.chunking import build_contextual_chunks  # noqa: E402
from rag_pipeline.embeddings import embed, has_real_embeddings  # noqa: E402


def main() -> None:
    load_env_local(REPO_ROOT)

    corpus_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO_ROOT, "sample-corpus")
    if not os.path.isdir(corpus_dir):
        print(f"No such directory: {corpus_dir}", file=sys.stderr)
        sys.exit(1)

    files = sorted(f for f in os.listdir(corpus_dir) if f.lower().endswith(".pptx"))
    if not files:
        print(
            f'No .pptx files found in {corpus_dir}. Run "npm run generate-corpus" first.',
            file=sys.stderr,
        )
        sys.exit(1)

    print(f"Ingesting {len(files)} file(s) from {corpus_dir}")
    print(
        "Using Azure AI Foundry embeddings."
        if has_real_embeddings()
        else "No AZURE_AI_API_KEY set — using local hash-embedding fallback (see rag_pipeline/embeddings.py)."
    )

    all_chunks: list[dict] = []

    for file in files:
        slides = extract_slide_texts(os.path.join(corpus_dir, file))
        if not slides:
            print(f"  \u26a0 {file}: no text extracted, skipping")
            continue

        deck_title = deck_title_from_slides(slides, file)
        chunks = build_contextual_chunks(file, deck_title, slides)
        embeddings = embed([c["embeddingText"] for c in chunks])

        for chunk, vector in zip(chunks, embeddings):
            all_chunks.append({**chunk, "embedding": vector})

        print(f'  \u2713 {file} \u2014 {len(chunks)} chunk(s) ("{deck_title}")')

    data_dir = os.path.join(REPO_ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    index_path = os.path.join(data_dir, "local-index.json")
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(all_chunks, f)

    print(f"\nIndexed {len(all_chunks)} chunk(s) from {len(files)} deck(s) \u2192 data/local-index.json")


if __name__ == "__main__":
    main()
