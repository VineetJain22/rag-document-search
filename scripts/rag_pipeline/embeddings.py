"""
Embeddings come from the same Azure AI Foundry resource as the rest of this
series — one endpoint/key surface, not a separate vendor integration.

This is the offline/ingest-time half. The query-time half lives in
src/lib/rag/embeddings.ts (TypeScript) and is called by the live Next.js API
route on every search request. The two are deliberately NOT shared code —
one runs as a batch script, the other inside a request handler, in a
different language and process. See ARCHITECTURE.md § "Python ingestion,
TypeScript serving" for why that duplication is a considered trade-off, not
an oversight.

Fallback: with no AZURE_AI_API_KEY configured, embed() uses a deterministic
hashed bag-of-words vector instead of calling a real embedding model — the
exact same FNV-1a-based algorithm as the TypeScript fallback, bucket for
bucket. That parity matters, not just for style: ingestion (this file) and
querying (embeddings.ts) are two different processes, and if a corpus gets
ingested in fallback mode, every live search also runs in fallback mode
(no AZURE_AI_API_KEY means neither side has one) — the query vector and the
indexed vectors have to land in the same hash buckets for the keyword-shaped
"semantic" score to mean anything at all. A hash mismatch between the two
languages would silently turn every similarity score into noise.
"""

import json
import math
import os
import re
import urllib.request

EMBEDDING_DIMS = 256


def has_real_embeddings() -> bool:
    return bool(os.environ.get("AZURE_AI_API_KEY") and os.environ.get("AZURE_AI_ENDPOINT"))


def embed(texts: list[str]) -> list[list[float]]:
    if not has_real_embeddings():
        return [_hash_embedding(t) for t in texts]

    endpoint = os.environ["AZURE_AI_ENDPOINT"]
    api_key = os.environ["AZURE_AI_API_KEY"]
    deployment = os.environ.get("AZURE_EMBEDDING_DEPLOYMENT", "text-embedding-3-small")

    req = urllib.request.Request(
        f"{endpoint}/openai/v1/embeddings",
        data=json.dumps({"input": texts, "model": deployment}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "api-key": api_key,
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req) as res:
        body = json.loads(res.read().decode("utf-8"))
    return [item["embedding"] for item in body["data"]]


def _hash_embedding(text: str) -> list[float]:
    """Deterministic, dependency-free pseudo-embedding for offline/demo use only.
    NOT semantically meaningful beyond exact/overlapping-keyword matches."""
    vec = [0.0] * EMBEDDING_DIMS
    for word in re.findall(r"[a-z0-9]+", text.lower()):
        bucket = _hash_string(word) % EMBEDDING_DIMS
        vec[bucket] += 1
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def _hash_string(s: str) -> int:
    """FNV-1a, 32-bit — bit-for-bit the same as the TypeScript fallback's
    hashString() in src/lib/rag/embeddings.ts (h ^= charCode; h = Math.imul(h,
    16777619); return Math.abs(h)). Verified to match for sample inputs; if
    this file or the TypeScript one ever changes, re-verify both sides
    produce identical buckets for the same word."""
    h = 2166136261 & 0xFFFFFFFF
    for ch in s:
        h = (h ^ ord(ch)) & 0xFFFFFFFF
        h = (h * 16777619) & 0xFFFFFFFF  # 32-bit multiply, same as Math.imul
    # Math.imul's result is a *signed* int32; Math.abs() of that is applied
    # last. h here is still the unsigned bit pattern, so: if the sign bit is
    # set, the signed value is negative and abs() = 2^32 - h; otherwise h
    # unsigned already equals the signed (non-negative) value.
    return (0x100000000 - h) if h >= 0x80000000 else h
