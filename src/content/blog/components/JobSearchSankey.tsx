import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react"
import {
  sankey,
  sankeyLinkHorizontal,
  type SankeyLink,
  type SankeyNode,
} from "d3-sankey"
import styles from "./JobSearchSankey.module.css"

interface Stage {
  name: string
  /** Used instead of the name where the chart is too narrow for it */
  short?: string
  description: string
  /** A color from the stylesheet, which has one value per theme */
  color: "blue" | "teal" | "purple" | "amber" | "rose" | "gray"
}

// Order matters: stages in the same column are drawn top to bottom as listed.
// Amber is where I said no, rose is where they did.
const STAGES = {
  applied: { name: "Applied", description: "Applications submitted", color: "blue" },
  rejectedEarly: {
    name: "Rejected (no interview)",
    short: "Rejected",
    description: "Rejected without an interview",
    color: "rose",
  },
  ghosted: { name: "Ghosted", description: "No response after applying or interviewing", color: "gray" },
  recruiter: {
    name: "Recruiter interview",
    short: "Recruiter",
    description: "Got to speak with someone, usually a recruiter",
    color: "teal",
  },
  withdrawn: { name: "Withdrawn", description: "I withdrew (compensation, values, etc.)", color: "amber" },
  technical: {
    name: "Technical interviews",
    short: "Technical",
    description: "Advanced to more technical rounds",
    color: "purple",
  },
  rejectedLate: {
    name: "Rejected (after interview)",
    short: "Rejected",
    description: "Rejected after at least one interview",
    color: "rose",
  },
  offer: { name: "Offer", description: "Received a job offer!", color: "teal" },
  declined: { name: "Declined", description: "I declined the offer", color: "amber" },
  accepted: { name: "Accepted 🦔", description: "Accepted, hello PostHog!", color: "teal" },
} satisfies Record<string, Stage>

type StageId = keyof typeof STAGES

const FLOWS: [from: StageId, to: StageId, count: number][] = [
  ["applied", "rejectedEarly", 34],
  ["applied", "ghosted", 73],
  ["applied", "recruiter", 30],
  ["recruiter", "withdrawn", 11],
  ["recruiter", "ghosted", 6],
  ["recruiter", "technical", 13],
  ["technical", "rejectedLate", 4],
  ["technical", "withdrawn", 3],
  ["technical", "offer", 6],
  ["offer", "declined", 5],
  ["offer", "accepted", 1],
]

type Node = SankeyNode<{ id: StageId }, object>
type Link = SankeyLink<{ id: StageId }, object>

const HEIGHT = 460
/** The article column on a desktop, which is what the build renders. */
const DEFAULT_WIDTH = 640
const NARROW = 520

const stage = (id: StageId): Stage => STAGES[id]
// After the layout runs, a link's ends are the node objects themselves
const ends = (link: Link) => ({ source: link.source as Node, target: link.target as Node })

const layout = (width: number) =>
  sankey<{ id: StageId }, object>()
    .nodeId((node) => node.id)
    .nodeWidth(width < NARROW ? 10 : 14)
    .nodePadding(22)
    .nodeSort(null)
    .extent([
      [0, 8],
      [width, HEIGHT - 12],
    ])({
    nodes: (Object.keys(STAGES) as StageId[]).map((id) => ({ id })),
    links: FLOWS.map(([source, target, value]) => ({ source, target, value })),
  })

const TOTAL = FLOWS.filter(([from]) => from === "applied").reduce((sum, [, , count]) => sum + count, 0)
const percent = (count: number, of: number) => `${((count / of) * 100).toFixed(1)}%`

type Hovered = { x: number; y: number } & ({ node: Node } | { link: Link })

export const JobSearchSankey = () => {
  const chartRef = useRef<HTMLDivElement>(null)
  const gradientId = useId()
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const [hovered, setHovered] = useState<Hovered | null>(null)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.round(entry.contentRect.width))
    })
    observer.observe(chartRef.current!)
    return () => observer.disconnect()
  }, [])

  const { nodes, links } = useMemo(() => layout(width), [width])
  const isNarrow = width < NARROW

  const pointAt = (event: PointerEvent) => {
    const box = chartRef.current!.getBoundingClientRect()
    // Keep the tooltip, centered on the pointer, inside the chart
    const margin = Math.min(130, box.width / 2)
    return {
      x: Math.min(box.width - margin, Math.max(margin, event.clientX - box.left)),
      y: event.clientY - box.top,
    }
  }

  const isDimmed = (link: Link) => {
    if (!hovered) return false
    if ("link" in hovered) return hovered.link !== link
    const { source, target } = ends(link)
    return hovered.node !== source && hovered.node !== target
  }

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.title}>Where {TOTAL} applications went</figcaption>
      <div ref={chartRef} className={styles.chart} onPointerLeave={() => setHovered(null)}>
        <svg viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
          <defs>
            {links.map((link, i) => {
              const { source, target } = ends(link)
              return (
                <linearGradient
                  key={i}
                  id={`${gradientId}-${i}`}
                  gradientUnits="userSpaceOnUse"
                  x1={source.x1}
                  x2={target.x0}
                >
                  <stop offset="0%" className={styles[stage(source.id).color]} />
                  <stop offset="100%" className={styles[stage(target.id).color]} />
                </linearGradient>
              )
            })}
          </defs>
          <g fill="none">
            {links.map((link, i) => (
              <path
                key={i}
                d={sankeyLinkHorizontal()(link) ?? undefined}
                stroke={`url(#${gradientId}-${i})`}
                strokeWidth={Math.max(1.5, link.width ?? 0)}
                className={`${styles.link} ${isDimmed(link) ? styles.dimmed : ""}`}
                onPointerMove={(event) => setHovered({ link, ...pointAt(event) })}
              />
            ))}
          </g>
          {nodes.map((node) => {
            const { name, short, color } = stage(node.id)
            const x0 = node.x0!
            const x1 = node.x1!
            // Only the first two columns have free space to their right
            const labelOnLeft = x0 > width * 0.4
            return (
              <g key={node.id} onPointerMove={(event) => setHovered({ node, ...pointAt(event) })}>
                <rect
                  x={x0}
                  y={node.y0}
                  width={x1 - x0}
                  height={Math.max(2, node.y1! - node.y0!)}
                  rx={2}
                  className={`${styles.node} ${styles[color]}`}
                />
                <text
                  x={labelOnLeft ? x0 - 8 : x1 + 8}
                  y={(node.y0! + node.y1!) / 2}
                  dy="0.35em"
                  textAnchor={labelOnLeft ? "end" : "start"}
                  className={styles.label}
                >
                  {isNarrow ? (short ?? name) : name}
                  <tspan className={styles.count} dx={6}>
                    {node.value}
                  </tspan>
                </text>
              </g>
            )
          })}
        </svg>
        {hovered && (
          <div className={styles.tooltip} style={{ left: hovered.x, top: hovered.y }} aria-hidden="true">
            <TooltipText hovered={hovered} />
          </div>
        )}
      </div>

      {/* The same numbers for screen readers, which get nothing from the drawing.
          In a div because a table won't shrink to .sr-only's one pixel. */}
      <div className="sr-only">
        <table>
          <caption>Where {TOTAL} applications went, by stage</caption>
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col">To</th>
              <th scope="col">Applications</th>
            </tr>
          </thead>
          <tbody>
            {FLOWS.map(([from, to, count]) => (
              <tr key={`${from}-${to}`}>
                <td>{stage(from).name}</td>
                <td>{stage(to).name}</td>
                <td>{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

const TooltipText = ({ hovered }: { hovered: Hovered }) => {
  if ("node" in hovered) {
    const { id, value = 0 } = hovered.node
    return (
      <>
        <strong>{stage(id).name}</strong>
        <span>{stage(id).description}</span>
        <span className={styles.count}>
          {value}
          {id !== "applied" && ` (${percent(value, TOTAL)} of all)`}
        </span>
      </>
    )
  }
  const { source, target } = ends(hovered.link)
  return (
    <>
      <strong>
        {stage(source.id).name} → {stage(target.id).name}
      </strong>
      <span className={styles.count}>
        {hovered.link.value} ({percent(hovered.link.value, source.value ?? TOTAL)})
      </span>
    </>
  )
}

export default JobSearchSankey
