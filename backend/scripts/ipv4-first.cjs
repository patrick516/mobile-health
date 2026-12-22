/**
 * Loaded only by `npm run dev` (see the `dev` script in package.json).
 *
 * On some developer machines the default IPv6 route is broken while IPv4
 * works. Node's happy-eyeballs (`autoSelectFamily`) then tries the Neon
 * host's AAAA record first, times out, and every query dies with
 * `ETIMEDOUT` — which Prisma reports as a bare
 * "Invalid `prisma.…()` invocation" with no reason attached.
 *
 * Disabling it makes the connection pick the first address `getaddrinfo`
 * returns (IPv4 here), so local development works. Production (`npm start`)
 * does not load this file and keeps Node's default dual-stack behaviour.
 */

try {
  require("net").setDefaultAutoSelectFamily(false);
} catch {
  // Older Node without the API — nothing to do.
}
