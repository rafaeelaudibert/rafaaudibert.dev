/**
 * Copies this page's address pointing at `id`, without the query (UTMs and
 * such). Returns false when the clipboard refuses.
 */
export async function copyPermalink(id: string) {
  try {
    await navigator.clipboard.writeText(
      `${location.origin}${location.pathname}#${id}`,
    )
    return true
  } catch {
    return false
  }
}
