// Build URL with proper base
export function buildUrl(path: string): string {
  // Get base path from global variable injected by server
  const basePath = (window as { __BASE_PATH__?: string }).__BASE_PATH__ || '';
  // In development, use relative URLs (proxy will handle it)
  // In production, prepend base path
  return basePath + path;
}

// Build root URL for global APIs (like Room API)
export function buildRootUrl(path: string): string {
  // Always use root path, ignore basePath
  return path;
}
