"""
Offline ingestion pipeline (Python) for the document-search RAG pattern.

This package mirrors src/lib/rag/*.ts module-for-module, but only the parts
that run at ingest time: pptx_extract.py <-> pptx-extract.ts, chunking.py <->
chunking.ts. The query-time modules (retrieval, rerank, generate, the local
vector store's read/search side) stay in TypeScript, since they run inside
the live Next.js API route. See ARCHITECTURE.md § "Python ingestion,
TypeScript serving" for why the pipeline is split across languages at this
particular seam rather than picking one language for the whole repo.
"""
