import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import createGlobe, { type Arc, type COBEOptions } from "cobe"
import type { AirportCode, CountryCode } from "../data/travel"
import { capture } from "../utils/analytics"
import { joinerWithAnd } from "../utils/string"
import styles from "./TravelGlobe.module.css"

interface MarkerInfo {
  location: [number, number]
  size: number
  id: AirportCode
  label: string
  countryCode: CountryCode
  fullName: string
  countryName: string
  flag: string
  years: number[]
}

interface ArcInfo {
  from: [number, number]
  to: [number, number]
  fromCode: AirportCode
  toCode: AirportCode
}

interface TravelGlobeProps {
  markers: MarkerInfo[]
  arcs: ArcInfo[]
  imagesByCountry?: Partial<Record<CountryCode, Array<{ src: string }>>>
  /** Shown as a band along the foot of the card, under the globe. */
  children?: ReactNode
}
const GLOBE_HEIGHT = 600
const INITIAL_PHI = -0.9 // mid-Atlantic between Americas and Europe
const INITIAL_THETA = 0.2
const ARC_GROW_SPEED = 1 / 40 // progress per frame (0→1), 40 frames ≈ 670ms per arc
const ARC_PAUSE_FRAMES = 30 // ~0.5s pause between arcs
const FLATTEN_SPEED = 1 / 50 // progress per frame between globe and map, ~0.8s

type View = "globe" | "map"
const VIEWS: [View, string][] = [
  ["globe", "Globe"],
  ["map", "Map"],
]

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

/**
 * How much to enlarge the flat map so it fills the card. At scale 1, cobe draws
 * the world this wide and half as tall. Phones stop short of filling the
 * height, or San Francisco and Rome wouldn't fit side by side.
 */
const mapCoverScale = (width: number) => {
  const mapWidth = Math.min(width * 1.4, GLOBE_HEIGHT * 1.6)
  return Math.min(1.7, Math.max(width / mapWidth, GLOBE_HEIGHT / (mapWidth / 2)))
}
/** Turns the map a little west, to center it between those two. */
const MAP_PHI_SHIFT = 0.27

const themeOptions = () => {
  const isDark = document.documentElement.classList.contains("theme-dark")
  return {
    dark: isDark ? 1 : 0,
    // Brighter in the dark, or the purple gets lost against the black
    arcColor: isDark ? [0.77, 0.38, 0.96] : [0.46, 0.07, 0.65],
    baseColor: isDark ? [0.3, 0.3, 0.3] : [1, 1, 1],
    glowColor: isDark ? [0.15, 0.15, 0.15] : [1, 1, 1],
  } satisfies Partial<COBEOptions>
}

/** The map has no shading to soften its dots, so they are drawn fainter there. */
const mapBrightness = (dark: number, flatness: number) =>
  dark ? 6 - 3.8 * flatness : 1.5 - 0.8 * flatness

function anchorCss(id: string, extra: string[] = []): string {
  return [
    "position: absolute",
    `position-anchor: --cobe-${id}`,
    "bottom: anchor(top)",
    "left: anchor(center)",
    "translate: -50% 0",
    `opacity: var(--cobe-visible-${id}, 0)`,
    ...extra,
  ].join(";")
}

export default function TravelGlobe({
  markers,
  arcs,
  imagesByCountry,
  children,
}: TravelGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const pointerInteracting = useRef<number | null>(null)
  const pointerInteractingY = useRef<number>(0)
  const movementX = useRef(0)
  const movementY = useRef(0)
  const phiRef = useRef(INITIAL_PHI)
  const scaleRef = useRef(1)
  const widthRef = useRef(0)
  const [view, setView] = useState<View>("globe")
  const viewRef = useRef<View>("globe")
  const [hoveredMarker, setHoveredMarker] = useState<MarkerInfo | null>(null)
  const [completedFlights, setCompletedFlights] = useState<
    Array<{ from: AirportCode; to: AirportCode }>
  >([])
  const [allFlightsRevealed, setAllFlightsRevealed] = useState(false)
  const showAllFlightsRef = useRef(false)

  // Dragging and zooming fire continuously. Collapse a burst into a single
  // event once the user pauses, so one spin of the globe is one event rather
  // than several hundred.
  const interactionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reportInteraction = useCallback((interactionType: "drag" | "zoom") => {
    if (interactionTimer.current) clearTimeout(interactionTimer.current)
    interactionTimer.current = setTimeout(() => {
      capture("world view interacted", { interaction_type: interactionType })
    }, 700)
  }, [])

  useEffect(
    () => () => {
      if (interactionTimer.current) clearTimeout(interactionTimer.current)
    },
    [],
  )

  // Globe + animation loop + arc reveal + labels (unified effect)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    widthRef.current = canvas.offsetWidth

    const onResize = () => {
      if (canvasRef.current) widthRef.current = canvasRef.current.offsetWidth
    }
    window.addEventListener("resize", onResize)

    // Plain scrolling belongs to the page: the globe is as tall as many
    // screens, so taking it over would trap readers on their way down.
    // Trackpad pinches arrive as wheel events with ctrlKey set.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      scaleRef.current = Math.max(
        0.8,
        Math.min(3, scaleRef.current - e.deltaY * 0.001)
      )
      reportInteraction("zoom")
    }
    canvas.addEventListener("wheel", onWheel, { passive: false })

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches

    let theme = themeOptions()
    const globe = createGlobe(canvas, {
      devicePixelRatio: 2,
      width: widthRef.current,
      height: GLOBE_HEIGHT,
      phi: phiRef.current,
      theta: INITIAL_THETA,
      ...theme,
      mapBrightness: mapBrightness(theme.dark, 0),
      diffuse: 1.2,
      mapSamples: 16000,
      markerColor: [0.29, 0.68, 0.5],
      markers: markers.map(({ location, size, id }) => ({
        location,
        size,
        id,
      })),
      arcs: [],
      arcWidth: 0.4,
      arcHeight: 0.3,
      opacity: prefersReducedMotion ? 1 : 0,
    })

    // Repaint in place when the theme changes, so the flights drawn so far stay
    const themeObserver = new MutationObserver(() => {
      theme = themeOptions()
      globe.update(theme)
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    // Labels + photo popups (require CSS anchor positioning)
    const labelEls: HTMLElement[] = []
    const popupOuters: HTMLElement[] = []
    const timers: number[] = []
    const supportsAnchor = CSS.supports?.("position-anchor: --x") ?? false
    const wrapper = canvas.parentElement

    if (supportsAnchor && wrapper) {
      // Airport code labels
      for (const m of markers) {
        const el = document.createElement("span")
        el.className = styles.label
        el.textContent = m.id
        el.style.cssText = anchorCss(m.id)
        el.addEventListener("mouseenter", () => setHoveredMarker(m))
        el.addEventListener("mouseleave", () => setHoveredMarker(null))
        wrapper.appendChild(el)
        labelEls.push(el)
      }

      // Photo popups
      if (imagesByCountry) {
        const countriesWithImages = Object.keys(imagesByCountry) as CountryCode[]
        if (countriesWithImages.length > 0) {
          const activePopupCountries = new Set<string>()

          const addPopup = () => {
            if (activePopupCountries.size >= 2) return
            const available = countriesWithImages.filter(
              (c) => !activePopupCountries.has(c)
            )
            if (available.length === 0) return
            const code =
              available[Math.floor(Math.random() * available.length)]
            const imgs = imagesByCountry[code]!
            const imgIndex = Math.floor(Math.random() * imgs.length)
            const img = imgs[imgIndex]
            const countryMarkers = markers.filter(
              (m) => m.countryCode === code
            )
            if (countryMarkers.length === 0) return
            const marker =
              countryMarkers[
                Math.floor(Math.random() * countryMarkers.length)
              ]

            activePopupCountries.add(code)

            const outer = document.createElement("div")
            outer.style.cssText = anchorCss(marker.id, [
              "transition: opacity 0.6s ease",
              "z-index: 0",
            ])

            const popup = document.createElement("div")
            popup.className = styles.photoPopup

            const imgEl = document.createElement("img")
            imgEl.src = img.src
            imgEl.alt = `${marker.countryName} travel`
            imgEl.className = styles.photoPopupImg
            popup.appendChild(imgEl)

            const badge = document.createElement("span")
            badge.className = styles.photoPopupBadge
            badge.textContent = marker.flag
            popup.appendChild(badge)

            outer.addEventListener("mouseenter", () => {
              outer.style.zIndex = "3"
              labelEls.forEach((l) => (l.style.opacity = "0.2"))
            })
            outer.addEventListener("mouseleave", () => {
              outer.style.zIndex = "0"
              markers.forEach((m, i) => {
                if (labelEls[i])
                  labelEls[i].style.opacity = `var(--cobe-visible-${m.id}, 0)`
              })
            })

            popup.addEventListener("click", () => {
              capture("photo card clicked", { source: "globe popup", country: code })
              document.dispatchEvent(
                new CustomEvent("travel:open-gallery", {
                  detail: { countryCode: code, imageIndex: imgIndex },
                })
              )
            })

            outer.appendChild(popup)
            wrapper.appendChild(outer)
            popupOuters.push(outer)

            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                popup.classList.add(styles.photoPopupVisible)
              })
            })

            const removeTimer = window.setTimeout(() => {
              popup.classList.remove(styles.photoPopupVisible)
              activePopupCountries.delete(code)
              const fadeTimer = window.setTimeout(() => outer.remove(), 700)
              timers.push(fadeTimer)
            }, 8000)
            timers.push(removeTimer)
          }

          const staggerTimer = window.setTimeout(() => {
            addPopup()
            const intervalTimer = window.setInterval(addPopup, 3000)
            timers.push(intervalTimer)
          }, 5000)
          timers.push(staggerTimer)
        }
      }
    }

    // Arc animation
    showAllFlightsRef.current = false
    setAllFlightsRevealed(false)
    setCompletedFlights([])

    let currentArcIndex = 0
    let arcProgress = 0
    let arcPauseCounter = 0
    let hasMarkedAllRevealed = false
    const completedArcs: Arc[] = []
    let cachedArcs: Arc[] = []
    let arcsDirty = false

    // Main animation loop
    let fadeIn = prefersReducedMotion ? 1 : 0
    let flatten = viewRef.current === "map" ? 1 : 0
    let frame = 0
    const animate = () => {
      frame = requestAnimationFrame(animate)
      if (fadeIn < 1) fadeIn = Math.min(1, fadeIn + 0.02)

      const theta = Math.max(
        -1.2,
        Math.min(1.2, INITIAL_THETA + movementY.current / 200)
      )

      const flattenTarget = viewRef.current === "map" ? 1 : 0
      if (prefersReducedMotion) flatten = flattenTarget
      else if (flatten < flattenTarget) flatten = Math.min(1, flatten + FLATTEN_SPEED)
      else if (flatten > flattenTarget) flatten = Math.max(0, flatten - FLATTEN_SPEED)

      const flatness = easeInOut(flatten)

      // Grow arcs one at a time with pause between
      const updatePayload: Record<string, unknown> = {
        phi: phiRef.current + movementX.current / 200 + MAP_PHI_SHIFT * flatness,
        theta,
        scale: scaleRef.current * (1 + (mapCoverScale(widthRef.current) - 1) * flatness),
        markerElevation: 0.02 / scaleRef.current,
        width: widthRef.current,
        height: GLOBE_HEIGHT,
        opacity: fadeIn,
        flatten: flatness,
        mapBrightness: mapBrightness(theme.dark, flatness),
      }

      if (showAllFlightsRef.current && currentArcIndex < arcs.length) {
        completedArcs.length = 0
        completedArcs.push(...arcs)
        cachedArcs = completedArcs.slice()
        currentArcIndex = arcs.length
        arcProgress = 0
        arcPauseCounter = 0
        setCompletedFlights(
          arcs.map((arc) => ({ from: arc.fromCode, to: arc.toCode }))
        )
        setAllFlightsRevealed(true)
        hasMarkedAllRevealed = true
        arcsDirty = true
      } else if (currentArcIndex < arcs.length) {
        if (arcPauseCounter > 0) {
          arcPauseCounter--
        } else {
          if (arcProgress === 0) {
            const arc = arcs[currentArcIndex]
            setCompletedFlights((prev) => [
              ...prev,
              { from: arc.fromCode, to: arc.toCode },
            ])
          }
          arcProgress = Math.min(1, arcProgress + ARC_GROW_SPEED)
          if (arcProgress >= 1) {
            completedArcs.push(arcs[currentArcIndex])
            cachedArcs = completedArcs.slice()
            currentArcIndex++
            arcProgress = 0
            arcPauseCounter = ARC_PAUSE_FRAMES
          }
        }
        arcsDirty = true
      }

      if (currentArcIndex >= arcs.length && !hasMarkedAllRevealed) {
        hasMarkedAllRevealed = true
        setAllFlightsRevealed(true)
      }

      if (arcsDirty) {
        const visibleArcs =
          currentArcIndex < arcs.length && arcProgress > 0
            ? [
                ...cachedArcs,
                {
                  from: arcs[currentArcIndex].from,
                  to: arcs[currentArcIndex].to,
                  progress: arcProgress,
                },
              ]
            : cachedArcs
        updatePayload.arcs = visibleArcs
        if (currentArcIndex >= arcs.length) arcsDirty = false
      }

      globe.update(updatePayload)
    }

    // Only draw while some of it is on screen
    const visibility = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      if (entry.isIntersecting) frame = requestAnimationFrame(animate)
    })
    visibility.observe(canvas)

    return () => {
      visibility.disconnect()
      cancelAnimationFrame(frame)
      themeObserver.disconnect()
      timers.forEach((t) => clearTimeout(t))
      popupOuters.forEach((el) => el.remove())
      labelEls.forEach((el) => el.remove())
      globe.destroy()
      // cobe wraps canvas in a div; unwrap to prevent nesting on re-creation
      const cobeWrapper = canvas.parentElement
      if (cobeWrapper && cobeWrapper !== containerRef.current) {
        cobeWrapper.replaceWith(canvas)
      }
      canvas.removeEventListener("wheel", onWheel)
      window.removeEventListener("resize", onResize)
    }
  }, [markers, arcs, imagesByCountry, reportInteraction])

  return (
    <section className={styles.section} aria-label="Interactive travel globe">
      <div className={styles.card}>
        <div ref={containerRef} className={styles.container}>
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            role="img"
            aria-label={`${view === "map" ? "Flat map" : "Globe"} with the ${markers.length} airports I have flown through and the ${arcs.length} flights between them`}
            // Swiping sideways spins it, swiping up or down scrolls the page
            style={{ touchAction: "pan-y" }}
            onPointerDown={(e) => {
              pointerInteracting.current = e.clientX - movementX.current
              pointerInteractingY.current = e.clientY - movementY.current
              canvasRef.current?.setPointerCapture(e.pointerId)
              if (canvasRef.current)
                canvasRef.current.style.cursor = "grabbing"
            }}
            onPointerUp={(e) => {
              if (pointerInteracting.current !== null) reportInteraction("drag")
              pointerInteracting.current = null
              canvasRef.current?.releasePointerCapture(e.pointerId)
              if (canvasRef.current)
                canvasRef.current.style.cursor = "grab"
            }}
            onPointerOut={() => {
              pointerInteracting.current = null
              if (canvasRef.current)
                canvasRef.current.style.cursor = "grab"
            }}
            onPointerMove={(e) => {
              if (pointerInteracting.current !== null) {
                movementX.current = e.clientX - pointerInteracting.current
                movementY.current = e.clientY - pointerInteractingY.current
              }
            }}
          />
          {hoveredMarker && (
            <div className={styles.tooltip}>
              <div className={styles.tooltipHeader}>
                <span className={styles.tooltipFlag}>{hoveredMarker.flag}</span>
                <span className={styles.tooltipCode}>{hoveredMarker.id}</span>
              </div>
              <div className={styles.tooltipName}>{hoveredMarker.fullName}</div>
              <div className={styles.tooltipCountry}>
                {hoveredMarker.countryName}
              </div>
              <div className={styles.tooltipYears}>
                Visited in {joinerWithAnd(hoveredMarker.years)}
              </div>
            </div>
          )}
          <div className={styles.controls}>
            <div role="group" aria-label="View" className={styles.views}>
              {VIEWS.map(([option, label]) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === view}
                  onClick={() => {
                    if (option === view) return
                    viewRef.current = option
                    setView(option)
                    capture("world view switched", { view: option })
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {!allFlightsRevealed && arcs.length > 0 && (
              <button
                type="button"
                className={styles.showAllFlightsButton}
                onClick={() => {
                  showAllFlightsRef.current = true
                  setAllFlightsRevealed(true)
                  capture("flights viewed all", { flight_count: arcs.length })
                }}
              >
                Show all flights
              </button>
            )}
          </div>
          {completedFlights.length > 0 && (
            <div className={styles.flightTicker}>
              {completedFlights.map((f, i) => (
                <span key={i} className={styles.flightTag}>
                  {f.from} → {f.to}
                </span>
              ))}
            </div>
          )}
        </div>
        {children}
      </div>
      <div className={styles.disclaimer}>
        Some domestic flights in Brazil omitted for simplicity.
      </div>
    </section>
  )
}
