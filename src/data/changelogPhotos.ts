import { travelPhotos } from "./travelPhotos"

export type ChangelogPhoto = {
  id: string
  originalSrc: string
  originalName: string
  originalBytes: number
  width: number
  height: number
  gallerySrc: string
  gallerySrcSet: string
  placeholderSrc: string
  placeholderGallerySrc: string
  alt: string
  description?: string
}

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const

function entryKey(year: number, month: string) {
  return `${year}-${month.toLowerCase()}`
}

function buildPhotosByEntryKey(): Record<string, ChangelogPhoto[]> {
  const map: Record<string, Array<ChangelogPhoto & { date: string }>> = {}

  for (const photo of travelPhotos) {
    const year = Number(photo.date.slice(0, 4))
    const monthIndex = Number(photo.date.slice(4, 6)) - 1
    if (monthIndex < 0 || monthIndex > 11) continue

    const month = MONTH_NAMES[monthIndex]
    const key = entryKey(year, month)

    if (!map[key]) map[key] = []
    map[key].push({
      id: photo.id,
      originalSrc: photo.originalSrc,
      originalName: photo.originalName,
      originalBytes: photo.originalBytes,
      width: photo.width,
      height: photo.height,
      gallerySrc: photo.gallerySrc,
      gallerySrcSet: photo.gallerySrcSet,
      placeholderSrc: photo.placeholderSrc,
      placeholderGallerySrc: photo.placeholderGallerySrc,
      alt: photo.alt,
      description: photo.description,
      date: photo.date,
    })
  }

  return Object.fromEntries(
    Object.entries(map).map(([key, photos]) => [
      key,
      photos
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(({ date: _date, ...photo }) => photo),
    ]),
  )
}

export const photosByEntryKey = buildPhotosByEntryKey()

let activeYear: number | undefined

export function resolveChangelogEntry(month: string, year?: number) {
  if (year !== undefined) activeYear = year

  const resolvedYear = year ?? activeYear
  const id = resolvedYear
    ? entryKey(resolvedYear, month)
    : month.toLowerCase()
  const photos = resolvedYear ? (photosByEntryKey[id] ?? []) : []
  const galleryLabel = resolvedYear ? `${month} ${resolvedYear}` : month

  return { entryId: id, photos, galleryLabel }
}

/** Leaves room for a "-2" on a repeated name, keeping links within 25 */
const MAX_SLUG_LENGTH = 23

/** Words that carry no meaning in a link, dropped wherever they appear */
const FILLER_WORDS = new Set([
  "a", "an", "the", "in", "of", "on", "at", "to", "from", "with", "as",
  "and", "by", "for", "during", "including", "after", "over", "s", "its",
  "seen", "called",
])

/**
 * "Buenos Aires skyline" → "buenos-aires-skyline": accents dropped, filler
 * words left out, then whole words up to MAX_SLUG_LENGTH, without a dangling
 * one- or two-letter word at the end ("barcelona-skyline-la").
 */
function slugify(text: string) {
  const all = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  const meaningful = all.filter((word) => !FILLER_WORDS.has(word))

  const words: string[] = []
  for (const word of meaningful.length > 0 ? meaningful : all) {
    if ([...words, word].join("-").length > MAX_SLUG_LENGTH) break
    words.push(word)
  }
  while (words.length > 1 && words[words.length - 1].length <= 2) words.pop()

  // A single word longer than the limit is cut
  return words.join("-") || all.join("-").slice(0, MAX_SLUG_LENGTH)
}

/**
 * Each photo's permalink, /changelog#buenos-aires-skyline, from the subject
 * of its description ("<Subject>, <context>"). A repeated name gets -2, -3
 * in date order. Shortening a subject shortens its link.
 */
function buildPhotoSlugs() {
  const slugs = new Map<string, string>()
  const counts = new Map<string, number>()
  for (const photo of travelPhotos) {
    const subject = photo.description?.split(", ")[0] ?? ""
    const base = slugify(subject) || slugify(photo.originalName.replace(/\.[^.]+$/, ""))
    const count = (counts.get(base) ?? 0) + 1
    counts.set(base, count)
    slugs.set(photo.id, count === 1 ? base : `${base}-${count}`)
  }
  return slugs
}

const photoSlugs = buildPhotoSlugs()

export const changelogGalleries = Object.fromEntries(
  Object.entries(photosByEntryKey).map(([key, photos]) => [
    key,
    photos.map((photo) => ({
      id: photo.id,
      slug: photoSlugs.get(photo.id),
      originalSrc: photo.originalSrc,
      originalName: photo.originalName,
      originalBytes: photo.originalBytes,
      src: photo.gallerySrc,
      srcSet: photo.gallerySrcSet,
      placeholderSrc: photo.placeholderGallerySrc,
      alt: photo.alt,
      description: photo.description,
      width: photo.width,
      height: photo.height,
    })),
  ]),
)

export const changelogGalleryLabels = Object.fromEntries(
  Object.keys(photosByEntryKey).map((key) => {
    const [year, month] = key.split("-")
    const label = month
      ? `${month.charAt(0).toUpperCase()}${month.slice(1)} ${year}`
      : key
    return [key, label]
  }),
)
