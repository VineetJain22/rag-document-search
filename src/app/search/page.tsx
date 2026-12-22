'use client'

import { useState } from 'react'
import Link from 'next/link'

interface Citation {
  chunkId: string
  deckTitle: string
  deckFile: string
  slideNumber: number
}

interface AnswerResult {
  mode: 'answer'
  text: string
  citations: Citation[]
  unresolvedCitations: string[]
  retrievedCount: number
}

interface RankedDeck {
  deckTitle: string
  deckFile: string
  matchCount: number
  totalScore: number
  topChunks: Array<{ slideNumber: number; content: string; score: number }>
}

interface DecksResult {
  mode: 'find-decks'
  decks: RankedDeck[]
}

type Result = AnswerResult | DecksResult

const G = '#005C32'
const GL = '#F2F7F4'

export default function DocumentSearchPage() {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'answer' | 'find-decks'>('answer')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function runSearch() {
    if (!query.trim() || loading) return
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/document-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, mode }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Search failed')
      setResult(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-dvh" style={{ background: GL, color: '#1a1a1a' }}>
      <header className="flex items-center justify-between px-6 py-4 border-b border-black/5" style={{ background: G }}>
        <div className="flex flex-col">
          <span className="text-[13px] font-bold text-white leading-tight">
            Document Search <em className="not-italic" style={{ color: '#fb923c' }}>RAG</em>
          </span>
          <span className="text-[9px] font-medium tracking-wide mt-1" style={{ color: 'rgba(255,255,255,0.38)' }}>
            Part 2 of 3 — chunking, retrieval, reranking, cited generation
          </span>
        </div>
        <Link href="/" className="text-xs font-medium text-white/70 hover:text-white transition-colors">
          ← Chat (Part 1)
        </Link>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-8">
        <p className="text-sm text-[#4b6358] mb-6 leading-relaxed">
          Indexed against the sample corpus in <code className="text-xs bg-black/5 px-1 py-0.5 rounded">sample-corpus/</code> (6
          fictional decks — see README). Run <code className="text-xs bg-black/5 px-1 py-0.5 rounded">npx tsx scripts/ingest.ts</code>{' '}
          first if search returns nothing.
        </p>

        <div className="flex gap-2 mb-3">
          <button
            onClick={() => setMode('answer')}
            className="text-xs font-semibold px-3 py-2 rounded-lg transition-colors"
            style={mode === 'answer' ? { background: G, color: '#fff' } : { background: '#fff', color: '#4b6358', border: '1px solid #d8e3dd' }}
          >
            Answer a question
          </button>
          <button
            onClick={() => setMode('find-decks')}
            className="text-xs font-semibold px-3 py-2 rounded-lg transition-colors"
            style={mode === 'find-decks' ? { background: G, color: '#fff' } : { background: '#fff', color: '#4b6358', border: '1px solid #d8e3dd' }}
          >
            Find the right decks
          </button>
        </div>

        <div className="flex gap-2 mb-6">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSearch()}
            placeholder={mode === 'answer' ? 'e.g. what faculty worked on the Solenne engagement?' : 'e.g. sustainability strategy work'}
            className="flex-1 px-4 py-2.5 rounded-xl border border-[#d8e3dd] bg-white text-sm outline-none focus:border-[#005C32]"
          />
          <button
            onClick={runSearch}
            disabled={loading || !query.trim()}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-40"
            style={{ background: G }}
          >
            {loading ? 'Searching…' : 'Search'}
          </button>
        </div>

        {error && <div className="text-sm text-red-600 mb-4">{error}</div>}

        {result?.mode === 'answer' && <AnswerView result={result} />}
        {result?.mode === 'find-decks' && <DecksView result={result} />}
      </main>
    </div>
  )
}

function AnswerView({ result }: { result: AnswerResult }) {
  return (
    <div className="bg-white rounded-2xl border border-[#d8e3dd] p-5">
      <p className="text-sm leading-relaxed whitespace-pre-wrap mb-4">{result.text}</p>

      {result.citations.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {result.citations.map((c) => (
            <span
              key={c.chunkId}
              className="text-[11px] font-medium px-2.5 py-1 rounded-lg"
              style={{ background: '#dde8e2', color: '#005C32' }}
            >
              📄 {c.deckTitle} · p.{c.slideNumber}
            </span>
          ))}
        </div>
      )}

      {result.unresolvedCitations.length > 0 && (
        <div className="text-[11px] text-amber-700 mt-2">
          ⚠ {result.unresolvedCitations.length} citation tag(s) the model emitted didn&apos;t match any retrieved slide — dropped rather
          than shown as if grounded. See generate.ts.
        </div>
      )}

      <div className="text-[11px] text-[#9ab5a4] mt-3">{result.retrievedCount} chunk(s) retrieved before reranking.</div>
    </div>
  )
}

function DecksView({ result }: { result: DecksResult }) {
  if (result.decks.length === 0) {
    return <div className="text-sm text-[#4b6358]">No matching decks.</div>
  }
  return (
    <div className="space-y-3">
      {result.decks.map((deck) => (
        <div key={deck.deckFile} className="bg-white rounded-2xl border border-[#d8e3dd] p-4">
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-sm font-semibold">{deck.deckTitle}</span>
            <span className="text-[11px] text-[#9ab5a4]">{deck.matchCount} matching slide(s)</span>
          </div>
          <div className="space-y-1.5">
            {deck.topChunks.map((c) => (
              <div key={c.slideNumber} className="text-xs text-[#4b6358]">
                <span className="font-medium text-[#005C32]">p.{c.slideNumber}:</span> {c.content.slice(0, 140)}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
