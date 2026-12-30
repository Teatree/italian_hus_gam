import type { PropertyConfig, PropertyData } from '../types';
import { dateKeyOrder } from '../game/schedule';

// ─────────────────────────────────────────────────────────────────────────────
//  AUTO-DISCOVERY
//  Every folder under src/properties/ (at any depth) that contains a `config.json` becomes
//  a property automatically — no registration needed. The property's own folder name is the
//  slug (use the DD_MM_YY date format to schedule it); parent folders like 2026_06/ are
//  purely organizational (grouping by month) and never part of the slug. Images in the
//  folder are picked up and ordered by filename (photo-1.png, photo-2.png, …).
//
//  To add a property: create src/properties/<YYYY_MM>/<DD_MM_YY>/ with a config.json and
//  6 images. That's it.
// ─────────────────────────────────────────────────────────────────────────────

// All config.json files, eagerly loaded as parsed objects.
const configModules = import.meta.glob('./**/config.json', { eager: true }) as Record<
  string,
  { default: PropertyData }
>;

// All photos, eagerly loaded as resolved (hashed) URL strings. Only `photo-*` files count as
// gameplay images, so authoring leftovers in a property folder (e.g. the preview.webp written
// by scripts/preview-shot.mjs) never sneak in as a 7th photo.
const imageModules = import.meta.glob('./**/photo-*.{png,jpg,jpeg,webp,avif}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

// The property folder is the file's direct parent: './2026_06/04_06_26/config.json' -> '04_06_26'
function folderOf(path: string): string {
  return path.match(/\/([^/]+)\/[^/]+$/)?.[1] ?? '';
}

function byFilename(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function buildRegistry(): Record<string, PropertyConfig> {
  const registry: Record<string, PropertyConfig> = {};

  for (const [path, mod] of Object.entries(configModules)) {
    const slug = folderOf(path);
    if (!slug) continue;

    const images = Object.entries(imageModules)
      .filter(([imgPath]) => folderOf(imgPath) === slug)
      .sort(([a], [b]) => byFilename(a, b))
      .map(([, url]) => url);

    const data = mod.default;
    registry[slug] = { slug, images, ...data };
  }

  return registry;
}

export const properties: Record<string, PropertyConfig> = buildRegistry();

// Every scheduled house (a slug that is a real DD_MM_YY date), oldest first.
const scheduled = Object.keys(properties)
  .map((slug) => ({ slug, order: dateKeyOrder(slug) }))
  .filter((p): p is { slug: string; order: number } => p.order !== null)
  .sort((a, b) => a.order - b.order)
  .map((p) => p.slug);

// "Casa Nº 147": a house's position among all scheduled houses, counted from the first one.
// Derived purely from the folder names, so adding a house needs no numbering by hand. A house
// that isn't on the schedule (a demo slug reached through OVERRIDE_SLUG) has no number.
export function houseNumber(slug: string): number | null {
  const i = scheduled.indexOf(slug);
  return i === -1 ? null : i + 1;
}

// Which house this really is, for analytics: the listing number in its link
// (.../immobile/34807454/ -> "34807454"). A house nobody played gets its folder copied to a
// new date, so the slug names a date, not a house; the listing number survives the copy. A
// link with no number in it stands for itself.
export function houseId(property: PropertyData): string {
  const link = (property.propertyUrl ?? '').trim();
  return link.replace(/[?#].*$/, '').match(/\d{5,}/)?.[0] ?? link;
}
