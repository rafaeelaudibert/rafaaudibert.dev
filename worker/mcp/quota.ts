/**
 * How many send_message emails may still go out today.
 *
 * The rate limit bindings only count per minute and per Cloudflare location.
 * This is one Durable Object for the whole world, so its count is exact. The
 * first message opens a 24 hour window; an alarm wipes everything when it
 * closes, so no visitor's network is remembered longer than that.
 */

import { DurableObject } from "cloudflare:workers"

/** From everyone together. */
const DAILY_LIMIT = 30
/**
 * From one network, so a single sender can't use up everyone's day. Not lower,
 * because hosted assistants call from their own servers and share addresses.
 */
const DAILY_LIMIT_PER_NETWORK = 10

const WINDOW_MS = 24 * 60 * 60 * 1000
const TOTAL_KEY = "total"

export type QuotaOutcome = "ok" | "network-limit" | "total-limit"

export class MessageQuota extends DurableObject {
  /** Counts one message, unless it is over a limit. Has no await, so calls can't interleave. */
  take(network: string): QuotaOutcome {
    const { kv } = this.ctx.storage
    const networkKey = `network:${network}`
    const total = kv.get<number>(TOTAL_KEY) ?? 0
    const fromNetwork = kv.get<number>(networkKey) ?? 0

    if (fromNetwork >= DAILY_LIMIT_PER_NETWORK) return "network-limit"
    if (total >= DAILY_LIMIT) return "total-limit"

    if (total === 0) void this.ctx.storage.setAlarm(Date.now() + WINDOW_MS)
    kv.put(TOTAL_KEY, total + 1)
    kv.put(networkKey, fromNetwork + 1)
    return "ok"
  }

  async alarm() {
    await this.ctx.storage.deleteAll()
  }
}
