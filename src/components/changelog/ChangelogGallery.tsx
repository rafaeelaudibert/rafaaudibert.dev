import { useEffect } from "react"
import ImageGallery, { type GalleryImage } from "../ImageGallery"
import { capture } from "../../utils/analytics"

/** Swap the fragment without a history entry or a scroll */
function replaceHash(hash: string) {
  try {
    history.replaceState(history.state, "", hash)
  } catch {
    // Safari throws after ~100 calls in a short window (holding an arrow
    // key); the address bar just lags behind the photo then
  }
}

interface ChangelogGalleryProps {
  galleries: Record<string, GalleryImage[]>
  labels: Record<string, string>
}

export default function ChangelogGallery({
  galleries,
  labels,
}: ChangelogGalleryProps) {
  useEffect(() => {
    const handler = (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest("[data-gallery-open]")
      if (!target) return

      const galleryId = target.getAttribute("data-gallery-open")
      if (!galleryId) return

      const imageIndex = Number(target.getAttribute("data-image-index") ?? "0")

      document.dispatchEvent(
        new CustomEvent("gallery:open", {
          detail: { galleryId, imageIndex },
        }),
      )
    }

    document.addEventListener("click", handler)
    return () => document.removeEventListener("click", handler)
  }, [])

  // A photo's link opens it, over its month so closing leaves the reader
  // there. hashchange covers a link pasted while already on the page.
  useEffect(() => {
    const openFromHash = () => {
      // Photos are linked as /changelog#buenos-aires-skyline; month
      // fragments match no photo and are left to the browser
      const slug = window.location.hash.slice(1)
      if (!slug) return

      for (const [galleryId, images] of Object.entries(galleries)) {
        const imageIndex = images.findIndex((image) => image.slug === slug)
        // Photos of months the changelog doesn't mention stay unlinked
        const entry = document.getElementById(galleryId)
        if (imageIndex === -1 || !entry) continue
        entry.scrollIntoView({ block: "start" })
        document.dispatchEvent(
          new CustomEvent("gallery:open", { detail: { galleryId, imageIndex } }),
        )
        return
      }
    }

    openFromHash()
    window.addEventListener("hashchange", openFromHash)
    return () => window.removeEventListener("hashchange", openFromHash)
  }, [galleries])

  if (Object.keys(galleries).length === 0) return null

  return (
    <ImageGallery
      galleries={galleries}
      labels={labels}
      ariaLabel="Changelog photo gallery"
      onOpen={(galleryId) => capture("gallery opened", { surface: "changelog", entry: galleryId })}
      onClose={(galleryId) => {
        capture("gallery closed", { surface: "changelog", entry: galleryId })
        // Back to the month the photo belongs to
        if (galleryId) replaceHash(`#${galleryId}`)
      }}
      onNavigate={(direction) => capture("gallery navigated", { surface: "changelog", direction })}
      onDownload={(image, index, galleryId) =>
        capture("photo downloaded", {
          surface: "changelog",
          photo_id: image.id,
          photo_index: index,
          entry: galleryId,
        })
      }
      onCopyLink={(image, index, galleryId) =>
        capture("permalink copied", {
          surface: "changelog",
          photo_id: image.id,
          photo_index: index,
          entry: galleryId,
        })
      }
      onViewImage={(image, index, galleryId) => {
        // The address bar follows the photo, so it can be shared as is
        if (image.slug) replaceHash(`#${image.slug}`)
        capture("photo viewed", {
          surface: "changelog",
          photo_id: image.id,
          photo_title: image.alt || image.description,
          photo_src: image.src,
          photo_index: index,
          entry: galleryId,
        })
      }}
    />
  )
}
