export type DiscoveryVia = 'opensearch' | 'form' | 'jsonld';

export interface SearchDiscovery {
  template: string;
  via: DiscoveryVia;
}

export function buildSearchUrl(template: string, query: string): string {
  const encoded = encodeURIComponent(query.trim());
  const inQueryString = template.indexOf('?') !== -1 && template.indexOf('?') < template.indexOf('{query}');
  return template.replace('{query}', inQueryString ? encoded.replace(/%20/g, '+') : encoded);
}

export function isValidTemplate(template: string): boolean {
  if (!template.includes('{query}')) return false;
  try {
    const u = new URL(template.replace('{query}', 'x'));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Registrable-ish domain used to decide which navigations stay inside a source session. */
export function siteDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const sld = parts[parts.length - 2];
  // Handle common second-level public suffixes (co.uk, com.br…).
  if (['co', 'com', 'net', 'org', 'ac', 'gov', 'edu'].includes(sld) && parts[parts.length - 1].length === 2) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}
