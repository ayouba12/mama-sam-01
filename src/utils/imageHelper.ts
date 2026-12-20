import { IMAGES } from '../assets/images';

function escapeXml(str: string): string {
  return str.replace(/[<>&"']/g, '');
}

export function createNeutralPlaceholderSvg(
  categoryName: string,
  productName: string = '',
  _brand: string = '',
  itemNumber?: number,
  _packageSize?: string
): string {
  const safeCategory = escapeXml((categoryName || 'Mama Sam').trim().substring(0, 28));

  // Subtle deterministic accent per product so each placeholder feels cohesive
  const seedStr = `${itemNumber ?? ''}-${productName}-${categoryName}`;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = ((hash << 5) - hash + seedStr.charCodeAt(i)) | 0;
  }
  const tints = [
    ['#f6f5f0', '#ece8dd', '#124b2e'],
    ['#f4f6f3', '#e7ede8', '#14532d'],
    ['#f7f4ef', '#eee6da', '#1b4332'],
    ['#f5f5f2', '#e9eae3', '#0f4c3a']
  ];
  const [bgStart, bgEnd, accent] = tints[Math.abs(hash) % tints.length];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bgStart}"/>
        <stop offset="100%" stop-color="${bgEnd}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#bg)"/>
    <rect x="18" y="18" width="364" height="364" rx="22" fill="#ffffff" fill-opacity="0.55" stroke="#d6d3c9" stroke-width="1.25"/>
    <g transform="translate(152, 134)">
      <circle cx="48" cy="48" r="46" fill="${accent}" fill-opacity="0.07"/>
      <circle cx="48" cy="48" r="35" fill="#ffffff" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.75"/>
      <path d="M35 41 L40 36 L56 36 L61 41 L65 41 A3 3 0 0 1 68 44 L68 60 A3 3 0 0 1 65 63 L31 63 A3 3 0 0 1 28 60 L28 44 A3 3 0 0 1 31 41 Z" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linejoin="round"/>
      <circle cx="48" cy="52" r="7.5" fill="none" stroke="${accent}" stroke-width="2"/>
    </g>
    <text x="200" y="266" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" fill="${accent}" text-anchor="middle" letter-spacing="0.5">${safeCategory.toUpperCase()}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Checks whether an image reference represents an authentic product photo
 * rather than a shared category banner key or empty value.
 */
export function isGenuineProductImage(imageKey?: string | null, imageStatus?: string): boolean {
  if (!imageKey || typeof imageKey !== 'string') return false;
  const trimmed = imageKey.trim();
  if (!trimmed || trimmed.startsWith('cat')) return false;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/api/uploads/')
  ) {
    return true;
  }

  if (trimmed.startsWith('data:image/') && !trimmed.startsWith('data:image/svg+xml')) {
    return true;
  }

  if (imageStatus === 'missing') return false;

  return trimmed in IMAGES.products;
}

/**
 * Resolves a single product's unique image.
 * Never maps unrelated products onto shared category banner photos.
 */
export function resolveProductImage(product: {
  image?: string | null;
  imageStatus?: string;
  category?: string;
  name?: string;
  brand?: string;
  itemNumber?: number;
  packageSize?: string;
}): string {
  const key = product.image?.trim() || '';

  if (isGenuineProductImage(key, product.imageStatus)) {
    if (key in IMAGES.products) {
      return IMAGES.products[key as keyof typeof IMAGES.products];
    }
    return key;
  }

  return createNeutralPlaceholderSvg(
    product.category || 'Mama Sam',
    product.name || '',
    product.brand || '',
    product.itemNumber,
    product.packageSize
  );
}

/**
 * Resolves storefront banners, categories, recipes, or uploaded image URLs.
 */
export function resolveImage(
  imageKey: string,
  category?: string,
  name?: string,
  brand?: string
): string {
  if (!imageKey) {
    return createNeutralPlaceholderSvg(category || 'Mama Sam', name, brand);
  }

  if (imageKey.startsWith('http') || imageKey.startsWith('/api/uploads/') || imageKey.startsWith('data:')) {
    return imageKey;
  }

  // General storefront & category banners
  if (imageKey === 'heroShopkeeper') return IMAGES.heroShopkeeper;
  if (imageKey === 'storefrontShop') return IMAGES.storefrontShop;
  if (imageKey in IMAGES.categories) {
    return IMAGES.categories[imageKey as keyof typeof IMAGES.categories];
  }

  // Recipe images
  if (imageKey === 'jollofRice') return IMAGES.jollofRice;
  if (imageKey === 'egusiSoup') return IMAGES.egusiSoup;
  if (imageKey === 'pepperSoup') return IMAGES.pepperSoup;
  if (imageKey === 'okraSoup') return IMAGES.okraSoup;

  // Dedicated product keys (for recipe ingredient thumbnails)
  if (imageKey in IMAGES.products) {
    return IMAGES.products[imageKey as keyof typeof IMAGES.products];
  }

  return createNeutralPlaceholderSvg(category || 'Mama Sam', name, brand);
}
