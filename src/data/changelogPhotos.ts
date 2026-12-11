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

function slugify(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

/**
 * Each photo's permalink, /changelog#buenos-aires-skyline: the subject of its
 * description ("<Subject>, <context>"), slugified. A repeated subject gets -2,
 * -3 in date order. Shortening a subject shortens its link.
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
