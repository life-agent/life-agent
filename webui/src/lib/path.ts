// Build URL with proper base
export function buildUrl(path: string): string {
  // In development, use relative URLs (proxy will handle it)
  // In production, use the same origin
  return path
}
