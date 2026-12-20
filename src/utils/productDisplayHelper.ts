const PLACEHOLDER_BRAND_PATTERNS = [
  'non identificata',
  'non identificato',
  'non chiaro',
  'non chiara',
  'non leggibile',
  'non disponibile',
  'marca/variante non chiara',
  'da verificare',
  'da accertare',
  'varie',
  'sconosciuta',
  'sconosciuto'
];

const PLACEHOLDER_ORIGIN_PATTERNS = [
  'da verificare',
  'da accertare',
  'non chiaro',
  'non chiara',
  'non leggibile',
  'non disponibile',
  'non identificat',
  'sconosciut'
];

/**
 * Returns a clean brand name, or empty string when missing/placeholder.
 */
export function getCleanBrand(brand?: string | null): string {
  if (!brand) return '';
  const trimmed = brand.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_BRAND_PATTERNS.some(p => lower.includes(p))) return '';
  return trimmed;
}

/**
 * Returns the brand only when it is valid AND not already present in the product name,
 * preventing duplicate text like "Maizena" right above "Maizena – Amido di mais".
 */
export function getNonDuplicateBrand(brand?: string | null, productName?: string | null): string {
  const clean = getCleanBrand(brand);
  if (!clean) return '';
  const nameLower = (productName || '').toLowerCase();
  if (nameLower.includes(clean.toLowerCase())) return '';
  return clean;
}

/**
 * Returns a clean top-row label for product cards without duplicating the product name.
 * Prefers a non-duplicate brand, otherwise shows the category (or subCategory).
 */
export function getCardTopLabel(product: {
  brand?: string | null;
  name?: string | null;
  category?: string | null;
  subCategory?: string | null;
}): string {
  const nameLower = (product.name || '').toLowerCase();
  const nonDupBrand = getNonDuplicateBrand(product.brand, product.name);
  if (nonDupBrand) return nonDupBrand;

  const sub = (product.subCategory || '').trim();
  const subLower = sub.toLowerCase();
  if (
    sub &&
    !PLACEHOLDER_BRAND_PATTERNS.some(p => subLower.includes(p)) &&
    !subLower.includes('da identificare') &&
    !nameLower.includes(subLower)
  ) {
    return sub;
  }

  return (product.category || '').trim();
}

/**
 * Returns a clean origin label, or empty string when placeholder ("Da verificare su etichetta", etc.).
 */
export function getCleanOrigin(origin?: string | null): string {
  if (!origin) return '';
  const trimmed = origin.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_ORIGIN_PATTERNS.some(p => lower.includes(p))) return '';
  return trimmed;
}

/**
 * Removes "da verificare" / placeholder wording from package sizes.
 * Examples:
 *  - "Da verificare su confezione" -> ""
 *  - "Bottiglia (volume da verificare)" -> "Bottiglia"
 *  - "Confezione rosa (peso da verificare)" -> "Confezione rosa"
 *  - "1 kg" -> "1 kg"
 */
export function getCleanPackageSize(packageSize?: string | null): string {
  if (!packageSize) return '';
  let cleaned = packageSize
    .replace(/\([^)]*(?:da verificare|da accertare|non leggibile|non chiar[oa])[^)]*\)/gi, '')
    .trim();
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    lower.includes('da verificare') ||
    lower.includes('da accertare') ||
    lower.includes('non leggibile') ||
    lower.includes('non disponibile')
  ) {
    return '';
  }
  return cleaned;
}

/**
 * Returns a clean observed/estimated price string, or empty string if unreadable/placeholder.
 */
export function getCleanObservedPrice(observedPrice?: string | null): string {
  if (!observedPrice) return '';
  const trimmed = observedPrice.trim();
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    lower === 'non leggibile' ||
    lower === 'non confermato' ||
    lower.includes('da verificare')
  ) {
    return '';
  }
  return trimmed;
}

/**
 * Cleans trailing placeholder phrases like "– marca non leggibile" from display titles.
 */
export function getCleanProductName(name?: string | null): string {
  if (!name) return '';
  return name
    .replace(/\s*[–-]\s*marca\s+non\s+leggibile\s*/gi, '')
    .replace(/\s*\([^)]*da\s+verificare[^)]*\)\s*/gi, '')
    .trim();
}
