/**
 * MCP server for rafaaudibert.dev, served at /mcp over Streamable HTTP.
 *
 * The server is stateless: every request builds a fresh McpServer and
 * transport, answers, and lets both go. There is no session id. The only
 * thing stored between calls is how many messages send_message has sent
 * today (see ./quota.ts).
 *
 * It speaks two generations of the protocol from the same tools: 2026-07-28,
 * where every request describes itself, and the 2025 revisions that open with
 * `initialize`, which older clients, plain curl and WebMCP.astro still use.
 */

import {
  createMcpHandler,
  isLegacyRequest,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server"
import { z } from "zod"

import { site } from "../../src/data/site"
import { BLOG_INDEX_PATH, type BlogIndexEntry } from "../../src/data/blogIndex"
import { deliverMessage, isFromAnotherSite, networkOf, type ContactMessage } from "../contact"
import type { MessageQuota } from "./quota"
import { ToolError, toolsFor, type ToolContext } from "./tools"

export interface McpEnv {
  ASSETS: Fetcher
  /**
   * Optional secret. When set and presented as a bearer token, the request is
   * treated as privileged. No private data is exposed yet; see tools.ts.
   */
  MCP_PRIVATE_KEY?: string
  /** The send_email binding and its destination, shared with the email form (../contact.ts). */
  CONTACT_EMAIL: SendEmail
  CONTACT_TO?: string
  /**
   * send_message's own limits, so agents can't use up the email form's. No
   * Turnstile stands in front of this tool, so without them it doesn't send.
   */
  MCP_MESSAGE_VISITOR_LIMIT?: RateLimit
  MCP_MESSAGE_GLOBAL_LIMIT?: RateLimit
  /** The daily cap behind those, counted worldwide. */
  MCP_MESSAGE_QUOTA?: DurableObjectNamespace<MessageQuota>
}

export const MCP_PATH = "/mcp"

// MCP clients that run in a browser (the MCP Inspector, web IDEs) need CORS.
// Everything here is public, so any origin may call it.
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-session-id, mcp-protocol-version, mcp-method, mcp-name, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
  "access-control-max-age": "86400",
}

const withCors = (response: Response) => {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

// The blog index is a build artifact, so it cannot change while this isolate
// is alive: a deploy replaces the isolate. Cache it for the isolate's lifetime.
let blogIndex: Promise<BlogIndexEntry[]> | undefined

const loadBlogIndex = (env: McpEnv, origin: string) => {
  blogIndex ??= env.ASSETS.fetch(new URL(BLOG_INDEX_PATH, origin)).then(async (response) => {
    if (!response.ok) {
      blogIndex = undefined
      throw new Error(`Blog index unavailable (${response.status})`)
    }
    return (await response.json()) as BlogIndexEntry[]
  })
  return blogIndex
}

const encoder = new TextEncoder()

/**
 * Constant-time comparison so the key cannot be guessed byte by byte. Every
 * byte is visited whether or not an earlier one already mismatched.
 */
function secretsMatch(candidate: string, secret: string): boolean {
  const a = encoder.encode(candidate)
  const b = encoder.encode(secret)
  let diff = a.byteLength ^ b.byteLength
  for (let i = 0; i < b.byteLength; i++) diff |= (a[i] ?? 0) ^ b[i]!
  return diff === 0
}

function isPrivileged(request: Request, env: McpEnv): boolean {
  if (!env.MCP_PRIVATE_KEY) return false
  const header = request.headers.get("authorization") ?? ""
  const token = header.replace(/^Bearer\s+/i, "")
  return secretsMatch(token, env.MCP_PRIVATE_KEY)
}

/**
 * Delivers a send_message call. An agent can't solve a Turnstile challenge, so
 * what guards the inbox here is counting. The per-minute limits are cheap and
 * stop bursts, but are per Cloudflare location; the quota behind them is exact
 * and caps the day.
 */
async function sendMessage(request: Request, env: McpEnv, message: ContactMessage) {
  // CORS lets any page call this server. Reading is fine, but a page must not
  // be able to send mail through its visitors, each with a fresh allowance
  if (isFromAnotherSite(request, new URL(request.url))) {
    throw new ToolError(`Web pages other than ${site.domain} can't send messages.`)
  }

  const { MCP_MESSAGE_VISITOR_LIMIT: visitors, MCP_MESSAGE_GLOBAL_LIMIT: everyone, MCP_MESSAGE_QUOTA: quota } = env
  if (!env.CONTACT_TO || !visitors || !everyone || !quota) {
    console.error("CONTACT_TO or a MCP_MESSAGE_* binding is not set, so send_message can't send.")
    throw new ToolError("Messages aren't set up here yet. Nothing was sent.")
  }

  const network = networkOf(request.headers.get("cf-connecting-ip") ?? "unknown")
  if (!(await visitors.limit({ key: network })).success) {
    throw new ToolError("Too many messages from here. Nothing was sent; try again in a minute.")
  }
  if (!(await everyone.limit({ key: "everyone" })).success) {
    console.error("send_message reached its ceiling and is turning messages away.")
    throw new ToolError("The inbox is full for now. Nothing was sent; try again in a minute.")
  }

  const outcome = await quota.getByName("everyone").take(network)
  if (outcome !== "ok") {
    console.error(`send_message reached its daily ${outcome} and is turning messages away.`)
    throw new ToolError(
      `${outcome === "network-limit" ? "Too many messages from here" : "The inbox is full"} for today. Nothing was sent; try again tomorrow, or use the email form on ${site.url}.`
    )
  }

  try {
    await deliverMessage(env.CONTACT_EMAIL, env.CONTACT_TO, message, {
      via: `the MCP server on ${site.domain}, probably by an AI assistant`,
      tag: `${site.domain} MCP`,
    })
  } catch (error) {
    console.error("The send_email binding rejected a send_message call:", error)
    throw new ToolError("The message didn't go through.")
  }
}

export function createMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    { name: site.domain, title: `${site.name}'s personal MCP server`, version: "2.0.0" },
    {
      // The lists only change with a deploy, and nothing here could announce it
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      instructions: [
        `Public information about ${site.name} (${site.fullName}), ${site.tagline}.`,
        `Everything here mirrors ${site.url}: profile, resume, travel history and blog posts.`,
        "Call get_profile first for an overview.",
        "Every tool is read-only except send_message, which emails Rafa: use it only when the user wants to get in touch, and confirm the text with them first.",
      ].join(" "),
    }
  )

  for (const tool of toolsFor(ctx.privileged)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: z.object(tool.inputSchema),
        annotations: tool.writes
          ? { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
          : { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          const result = await tool.handler(args, ctx)
          return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] }
        } catch (error) {
          if (error instanceof ToolError) {
            return { isError: true, content: [{ type: "text", text: error.message }] }
          }
          throw error
        }
      }
    )
  }

  server.registerResource(
    "llms.txt",
    `${site.url}/llms.txt`,
    {
      title: "llms.txt",
      description: "A plain-text overview of the site and its owner, in the llms.txt convention.",
      mimeType: "text/plain",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/plain", text: await ctx.loadLlmsTxt() }],
    })
  )

  return server
}

export async function handleMcpRequest(request: Request, env: McpEnv): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }

  if (request.method === "GET" || request.method === "HEAD") {
    // MCP clients may open a GET stream (Accept: text/event-stream) to
    // receive server-initiated messages. A stateless server has none to
    // send, and the spec allows declining with 405 rather than holding an
    // idle stream open.
    const accept = request.headers.get("accept") ?? ""
    if (accept.includes("text/event-stream")) {
      return new Response("This server is stateless and does not push messages. POST JSON-RPC to this URL.", {
        status: 405,
        headers: { ...CORS_HEADERS, allow: "POST, OPTIONS" },
      })
    }
    // Anyone else on GET is a browser: hand back the docs page the Astro
    // build produced at /mcp/.
    return env.ASSETS.fetch(request)
  }

  const origin = new URL(request.url).origin
  const ctx: ToolContext = {
    privileged: isPrivileged(request, env),
    loadBlogIndex: () => loadBlogIndex(env, origin),
    loadLlmsTxt: () => env.ASSETS.fetch(new URL("/llms.txt", origin)).then((r) => r.text()),
    sendMessage: (message) => sendMessage(request, env, message),
  }

  if (!(await isLegacyRequest(request))) {
    const handler = createMcpHandler(() => createMcpServer(ctx), {
      legacy: "reject",
      // A subscriptions/listen stream would stay open with nothing to say
      maxSubscriptions: 0,
      onerror: (error) => console.warn("MCP:", error.message),
    })
    return withCors(await handler.fetch(request))
  }

  // createMcpHandler can serve the 2025 revisions too, but only as an event
  // stream. This transport answers them in JSON, which WebMCP.astro and the
  // curl example on /mcp rely on.
  const server = createMcpServer(ctx)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  })
  await server.connect(transport)

  try {
    return withCors(await transport.handleRequest(request))
  } finally {
    // The response body has been produced by now (JSON mode), so nothing is
    // cut short. This just releases the per-request server.
    void transport.close()
  }
}
