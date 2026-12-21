# Agent Guidelines for rafaaudibert.dev

This document provides guidelines for AI agents working on this codebase.

## Project Overview

This is a personal portfolio website built with [Astro](https://astro.build/). It uses:

- **Astro** for static site generation
- **TypeScript** for type safety
- **CSS custom properties** for theming (light/dark mode)
- **Custom web components** for interactive elements

## Checks

- `bun run build` builds the site into `dist/`; `bunx wrangler dev` then serves it together with the Worker.
- `bun run typecheck` checks the site with `astro check` and the Worker with `tsc`. They are separate TypeScript projects (`tsconfig.json` and `worker/tsconfig.json`) because the Worker's runtime types redeclare browser globals.
- `bun run check` validates the travel photos' metadata and captions, and also runs before each commit.

## Accessibility Requirements

All changes must maintain or improve keyboard accessibility. Follow these practices:

### 1. Focus Indicators

- **Always use `:focus-visible`** instead of just `:focus` to avoid showing focus rings on mouse clicks
- Focus indicators should use `outline: 2px solid var(--accent-regular)` with `outline-offset: 2px`
- Never use `outline: none` without providing an alternative focus indicator
- The global styles in `src/styles/global.css` provide baseline focus styles

```css
/* Good - only shows on keyboard navigation */
element:focus-visible {
  outline: 2px solid var(--accent-regular);
  outline-offset: 2px;
}

/* Bad - removes focus indicator entirely */
element:focus {
  outline: none;
}
```

### 2. Interactive Elements

- **Buttons**: Use native `<button>` elements when possible - they're keyboard accessible by default
- **Links**: Use `<a>` elements for navigation, `<button>` for actions
- **Custom interactive elements**: Must have:
  - `tabindex="0"` to make them focusable
  - `role` attribute (e.g., `role="button"`)
  - `aria-label` for non-text content
  - Keyboard event handlers for Enter and Space keys

```astro
<!-- Good - keyboard accessible custom element -->
<div
  tabindex="0"
  role="button"
  aria-label="Description of action"
  on:keydown={(e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleAction();
    }
  }}
>
  Interactive content
</div>
```

### 3. Skip Links

- The `BaseLayout.astro` includes a skip link that targets `#main-content`
- All pages should ensure their main content container has `tabindex="-1"` so it can receive focus
- The skip link is visually hidden until focused

### 4. Modals

- Modals should close when Escape key is pressed
- Focus should return to the trigger element when closed
- Consider focus trapping for modal dialogs

### 5. External Links

- Links that open in new tabs should indicate this to screen readers
- Use the `Link.astro` component for every anchor, internal (`external={false}`) or external. External links open in a new tab, add "(opens in new tab)" for screen readers, and get UTM parameters (`utm_source` this domain, `utm_medium` referral, `utm_campaign` the page, `utm_content` from the `utm` prop). Pass `utm={false}` where the raw URL matters, such as the resume, whose print stylesheet prints link addresses. `class` and other attributes pass through, so scoped styles keep working. The one exception is the HTML strings in `src/data/resume.ts`, which go through `set:html` and also feed the MCP Worker: they use bare `<a href='…'>`, `resume.astro` adds the new-tab handling, and `worker/mcp/text.ts` turns them into Markdown links
- Include `rel="noopener noreferrer"` for security

### 6. Images and Visual Content

- All `<img>` elements must have `alt` attributes
- Decorative images should have `alt=""`
- Interactive images need `role="button"` and keyboard handlers
- Complex visualizations (like the globe) should have:
  - `role="img"` with descriptive `aria-label`
  - `aria-live` for dynamic content updates
  - `role="alert"` for error states

### 7. Form Elements

- All form inputs must have associated `<label>` elements
- Use `aria-describedby` for additional help text
- Error messages should use `aria-live="polite"` or `role="alert"`

### 8. ARIA Attributes

Common ARIA patterns used in this codebase:

| Attribute             | Usage                                           |
| --------------------- | ----------------------------------------------- |
| `aria-expanded`       | Toggle buttons (menu, accordion)                |
| `aria-pressed`        | Toggle buttons with on/off state (theme toggle) |
| `aria-label`          | Labels for elements without visible text        |
| `aria-hidden="true"`  | Decorative elements (icons next to text)        |
| `aria-current="page"` | Current page in navigation                      |
| `aria-live`           | Dynamic content regions                         |

### 9. Print

- `.no-print` (global) hides an element when printing. An experience in `src/data/resume.ts` can be marked `print: false` to get the class, so the printed resume stays at two pages without the stylesheet knowing any company names.
- The printed resume shows the address only after company links. Links inside the resume's HTML strings stay clickable in the PDF but print as plain text, so they cost no extra lines.

### 10. Screen Reader Text

Use the `.sr-only` utility class for screen-reader-only text:

```astro
<span class="sr-only">Descriptive text for screen readers</span>
```

## Theming

- The site supports light and dark themes
- Use CSS custom properties for colors (e.g., `var(--gray-0)`, `var(--accent-regular)`)
- Test both themes when adding visual changes
- Respect `prefers-reduced-motion` for animations
- Support `forced-colors` mode for high contrast users

## Typography

Fonts are self-hosted through the Astro Fonts API (`fonts` in `astro.config.mjs`), which defines `--font-rubik`, `--font-literata`, `--font-public-sans` and `--font-ibm-plex-mono`. Never reference those directly; use the role variables from `src/styles/global.css`:

| Variable         | Family        | Role                                          |
| ---------------- | ------------- | --------------------------------------------- |
| `--font-brand`   | Rubik         | Headings                                      |
| `--font-reading` | Literata      | Prose read as sentences (`.text-reading`, `.text-dek`) |
| `--font-body`    | Public Sans   | Interface text: nav, buttons, forms, cards    |
| `--font-mono`    | IBM Plex Mono | Metadata, labels and code (`.text-meta`, `.eyebrow`, `code`) |

Every role stack starts with `--font-flags`, the `@font-face` that `country-flag-emoji-polyfill` injects on browsers without flag glyphs (Windows). It is scoped by `unicode-range` to flag codepoints, so it is harmless elsewhere, but a flag emoji in an element whose stack does not include it renders as two letters. When adding a new `font-family` declaration, use a role variable rather than a raw family list.

Open Graph images (`src/pages/og.png.ts`, `src/pages/blog/[...slug]/og.png.ts`) are rendered with satori from `src/components/og/*`. They use the same families, read from the `@fontsource/*` dev dependencies via `src/utils/og.ts` because satori needs raw WOFF/TTF bytes. satori follows CSS paint order, so content over the absolutely positioned background needs `position: relative`. Adding a weight or style to an OG image means adding the matching file there. Check a card at `/og.png` or `/blog/<slug>/og.png` on the dev server.

Blog cover images are generated, not hand-made: `bun run blog-covers` runs `scripts/generate-blog-covers.ts`, which draws one SVG per post (navy backdrop with the header glow, a dot grid, and a monoline diagram of the post's subject in the site palette, no text) and rasterises it to `src/assets/blog/<slug>.png` at 1600x900. A new post gets a new drawing function in that script and an `img`/`img_alt` pair in its frontmatter; do not drop stock images or screenshots in. The `blog-cover` skill in `.claude/skills/` describes the style and the steps.

The favicon and app icons are generated too: `bun run icons` draws the header aurora tile and writes `public/favicon.svg`, `favicon.ico`, `favicon.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` and `logo.png`. Change the drawing in `scripts/generate-icons.ts`, never the files.

Code blocks are rendered by Expressive Code; its options live in `ec.config.mjs`, not `astro.config.mjs`, because the `<Code>` component on `/mcp` reads them at render time.

## Client-side navigation

Every page includes Astro's `ClientRouter` (in `MainHead.astro`), so links swap the page in place and elements that share a `transition:name` morph between pages: the nav's purple highlight (`nav-active`), and a blog card's label and cover into the post's title block and cover. Two rules follow:

- A `<script>` in a page or component runs once per full load, not per navigation. Anything that queries or binds to the DOM must do so inside `document.addEventListener("astro:page-load", ...)`, which also fires on the first load. Custom elements and React islands need nothing extra.
- The router replaces `<html>`'s attributes; the theme class is carried over in `MainHead.astro`'s `astro:before-swap` handler. Do not move that to `astro:after-swap`: the new page would be painted light first. Only a click on the toggle saves a theme; until then the site follows the system setting.
- `Nav.astro` decides in `astro:after-preparation` whether the highlight should slide (active item changed and the old highlight is on screen) and otherwise strips the name from both snapshots. Back navigation to a scrolled page is the case that needs this.

## Travel globe

`TravelGlobe.tsx` draws with cobe, as a globe or as a flat map (`flatten`). Update the running globe with `globe.update()`, including for theme changes: creating it again restarts the flights. Plain wheel and vertical swipes belong to the page; zooming takes Ctrl/⌘ or a pinch.

## Component Patterns

### Creating New Components

1. Use semantic HTML elements where possible
2. Include `:hover` and `:focus` states together
3. Add `transition` for smooth state changes
4. Test keyboard navigation

### Existing Components to Reference

- `Nav.astro` - Header row plus the pill of links; on phones the pill takes its own row and scrolls sideways
- `ThemeToggle.astro` - Toggle button with aria-pressed
- `SplitHeader.astro` / `PageHeader.astro` - Page headers with a photo or a frosted card
- `Link.astro` - The anchor: new-tab handling, screen-reader text and UTMs
- `PostPreview.astro` - Card component with focus styles
