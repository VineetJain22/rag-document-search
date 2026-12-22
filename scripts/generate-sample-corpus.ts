/**
 * Builds a small corpus of clearly-fictional PPTX decks so the ingestion
 * pipeline is demonstrable end-to-end without any real documents. Run:
 *
 *   npx tsx scripts/generate-sample-corpus.ts
 *
 * The production version of this pattern ran against several hundred real
 * PPTX proposals — this corpus is for demonstration only, not a claim about
 * scale. See README.md.
 */
import pptxgen from 'pptxgenjs'
import path from 'path'
import fs from 'fs'

interface DeckSpec {
  file: string
  title: string
  sections: Array<{ heading: string; slides: string[] }>
}

const DECKS: DeckSpec[] = [
  {
    file: 'northwind-retail-engagement.pptx',
    title: 'Northwind Retail — Store Ops Modernization',
    sections: [
      {
        heading: 'Client Context',
        slides: [
          'Northwind Retail operates 340 stores across the Midwest.\nLeadership requested a review of in-store operations efficiency.',
          'Current state: manual inventory counts, paper-based shift handoffs, no unified POS analytics.',
        ],
      },
      {
        heading: 'Proposed Approach',
        slides: [
          'Phase 1: Instrument 12 pilot stores with handheld scanners and a shared dashboard.',
          'Phase 2: Roll out store-level analytics to all 340 locations over two quarters.',
          'Phase 3: Predictive restocking model trained on 18 months of pilot data.',
        ],
      },
      {
        heading: 'Investment',
        slides: ['Estimated engagement: 14 weeks, cross-functional team of 6.\nBudget range: $480K-$620K depending on pilot store count.'],
      },
    ],
  },
  {
    file: 'aurora-health-leadership-programme.pptx',
    title: 'Aurora Health Network — Clinical Leadership Programme',
    sections: [
      {
        heading: 'Programme Objectives',
        slides: [
          'Develop a cohort of 40 clinical directors into general-manager-level leaders over 9 months.',
          'Address a specific gap raised in the RFP: directors are strong clinically but under-prepared for P&L ownership.',
        ],
      },
      {
        heading: 'Module Design',
        slides: [
          'Module 1 — Financial literacy for clinicians: reading a hospital P&L, unit economics of a ward.',
          'Module 2 — Change leadership: case-based teaching using Aurora\'s own 2024 restructuring as a live case.',
          'Module 3 — Negotiation and stakeholder management with physician groups.',
        ],
      },
      {
        heading: 'Faculty',
        slides: [
          'Lead faculty: healthcare operations specialist, 15 years teaching hospital-system executives.\nSupported by two adjunct faculty with clinical backgrounds.',
        ],
      },
    ],
  },
  {
    file: 'solenne-energy-digital-transformation.pptx',
    title: 'Solenne Energy — Digital Transformation Roadmap',
    sections: [
      {
        heading: 'Why Now',
        slides: [
          'Solenne Energy\'s board has mandated a digital-first operating model by 2027.\nCurrent systems: 6 legacy platforms with no shared data layer.',
        ],
      },
      {
        heading: 'Workstreams',
        slides: [
          'Workstream A: Unified data platform consolidating SCADA, billing, and field-service systems.',
          'Workstream B: Leadership capability building — 25 senior managers through a dedicated programme.',
          'Workstream C: Change management and internal communications plan.',
        ],
      },
      {
        heading: 'Risks',
        slides: [
          'Primary risk: legacy system vendor contracts don\'t expire until 2026, creating a parallel-run cost.\nMitigation: phased cutover by business unit, starting with the smallest region.',
        ],
      },
    ],
  },
  {
    file: 'meridian-bank-sustainability-strategy.pptx',
    title: 'Meridian Bank — Sustainability Strategy Offsite',
    sections: [
      {
        heading: 'Context',
        slides: [
          'Meridian Bank\'s executive committee requested a 2-day offsite on sustainability as a business opportunity, not just a compliance requirement.',
        ],
      },
      {
        heading: 'Day 1 — Reframing Sustainability',
        slides: [
          'Morning: sustainability as competitive advantage — case studies from retail banking and asset management.',
          'Afternoon: scenario planning exercise — three future regulatory environments through 2030.',
        ],
      },
      {
        heading: 'Day 2 — Commitments',
        slides: [
          'Morning: business-unit breakouts draft one sustainability commitment each.',
          'Afternoon: executive committee ratifies a bank-wide sustainability charter.',
        ],
      },
    ],
  },
  {
    file: 'solenne-energy-faculty-profiles.pptx',
    title: 'Solenne Energy Engagement — Faculty Profiles',
    sections: [
      {
        heading: 'Faculty Profiles',
        slides: [
          'Dr. Elena Marsh — energy-sector operations faculty, former utility-company COO, teaches Workstream A.',
          'Prof. Raj Patel — organizational change faculty, led the leadership-capability design for Workstream B.',
        ],
      },
    ],
  },
  {
    file: 'northwind-retail-template-cover.pptx',
    title: 'Proposal Template — Cover & Standard Appendix',
    sections: [
      {
        heading: 'Standard Cover',
        slides: [
          'Proposal Template — Cover Page',
          'Standard engagement terms and confidentiality notice apply to all proposals issued under this template.',
        ],
      },
    ],
  },
]

async function main() {
  const outDir = path.join(process.cwd(), 'sample-corpus')
  fs.mkdirSync(outDir, { recursive: true })

  for (const deck of DECKS) {
    const pres = new pptxgen()
    pres.defineLayout({ name: 'LAYOUT_16x9', width: 10, height: 5.63 })
    pres.layout = 'LAYOUT_16x9'

    // Title slide doubles as the "deck title" source for chunking.ts (it
    // reads the first slide's first line as the deck title).
    const titleSlide = pres.addSlide()
    titleSlide.addText(deck.title, { x: 0.5, y: 2.2, w: 9, h: 1.2, fontSize: 28, bold: true })

    for (const section of deck.sections) {
      const dividerSlide = pres.addSlide()
      dividerSlide.addText(section.heading, { x: 0.5, y: 2.2, w: 9, h: 1, fontSize: 24, bold: true })

      for (const slideText of section.slides) {
        const slide = pres.addSlide()
        slide.addText(slideText, { x: 0.6, y: 0.5, w: 8.8, h: 4.6, fontSize: 16, valign: 'top' })
      }
    }

    const outPath = path.join(outDir, deck.file)
    await pres.writeFile({ fileName: outPath })
    console.log(`✓ ${deck.file}`)
  }

  console.log(`\nWrote ${DECKS.length} sample decks to sample-corpus/`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
