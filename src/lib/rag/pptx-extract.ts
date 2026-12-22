import JSZip from 'jszip'
import type { SlideText } from './types'

/**
 * Pulls plain text out of a .pptx, one entry per slide, in slide order.
 *
 * A .pptx is a zip of XML parts — slide text lives in ppt/slides/slideN.xml as
 * a sequence of <a:t> runs. We don't need a full OOXML parser for this: a
 * regex over <a:t>...</a:t> is enough to get the words on the slide, which is
 * all the chunking/embedding layer below actually needs.
 */
export async function extractSlideTexts(buffer: Buffer): Promise<SlideText[]> {
  const zip = await JSZip.loadAsync(buffer)

  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => slideNumberOf(a) - slideNumberOf(b))

  const slides: SlideText[] = []
  for (const file of slideFiles) {
    const xml = await zip.files[file].async('string')
    const rawText = extractRuns(xml)
    if (rawText.trim()) {
      slides.push({ slideNumber: slideNumberOf(file), rawText })
    }
  }
  return slides
}

/** Deck title: the title placeholder text of slide 1, falling back to the filename. */
export function deckTitleFromSlides(slides: SlideText[], fallback: string): string {
  const first = slides[0]?.rawText.split('\n')[0]?.trim()
  return first && first.length > 0 && first.length < 120 ? first : fallback
}

function slideNumberOf(filename: string): number {
  const match = filename.match(/slide(\d+)\.xml$/)
  return match ? Number(match[1]) : 0
}

function extractRuns(slideXml: string): string {
  const runs = [...slideXml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]))
  // Each <a:t> run is one text fragment within a paragraph; join on newline so
  // the heuristics in chunking.ts (title length, line count) stay meaningful.
  return runs.join('\n')
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}
