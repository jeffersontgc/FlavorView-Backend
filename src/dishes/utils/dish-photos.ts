import { BadRequestException } from '@nestjs/common';
import { DISH_LIMITS, DISH_MESSAGES } from '../../utils/constants.js';

/**
 * The dish gallery: `imageUrls` in the owner's order, and `imageUrl`, the main
 * photo, always one of them (null when there is none).
 */
export interface DishPhotos {
  imageUrl: string | null;
  imageUrls: string[];
}

// What a create or update sent: undefined leaves the value as it is.
export interface DishPhotosChange {
  imageUrl?: string | null;
  imageUrls?: string[] | null;
}

export const EMPTY_DISH_PHOTOS: DishPhotos = { imageUrl: null, imageUrls: [] };

/**
 * The stored gallery, read the way the backfill migration writes it: a dish
 * saved before the gallery has only `imageUrl`, which is its one photo.
 */
export const readDishPhotos = (dish: { imageUrl: string | null; imageUrls?: string[] | null }): DishPhotos => {
  const imageUrls = dish.imageUrls?.length ? dish.imageUrls : dish.imageUrl ? [dish.imageUrl] : [];
  const imageUrl = dish.imageUrl && imageUrls.includes(dish.imageUrl) ? dish.imageUrl : (imageUrls[0] ?? null);
  return { imageUrl, imageUrls };
};

const assertValidList = (imageUrls: string[]): void => {
  if (imageUrls.length > DISH_LIMITS.MAX_PHOTOS) throw new BadRequestException(DISH_MESSAGES.TOO_MANY_PHOTOS);
  if (new Set(imageUrls).size !== imageUrls.length) throw new BadRequestException(DISH_MESSAGES.DUPLICATE_PHOTOS);
};

/**
 * Main photo of a new list when none was chosen: the current one if it stays;
 * if it was removed, the photo that followed it (or, at the end, the one before);
 * with no current main, the first.
 */
const pickFallbackMain = (current: DishPhotos, imageUrls: string[]): string | null => {
  if (current.imageUrl && imageUrls.includes(current.imageUrl)) return current.imageUrl;
  const removedAt = current.imageUrl ? current.imageUrls.indexOf(current.imageUrl) : -1;
  if (removedAt >= 0) {
    const survivors = [...current.imageUrls.slice(removedAt + 1), ...current.imageUrls.slice(0, removedAt).reverse()];
    const next = survivors.find((url) => imageUrls.includes(url));
    if (next) return next;
  }
  return imageUrls[0] ?? null;
};

// Only `imageUrl` was sent: it becomes main (a new URL takes the old main's place), null removes the main.
const applyMainOnly = (current: DishPhotos, imageUrl: string | null): DishPhotos => {
  if (imageUrl === null) {
    const imageUrls = current.imageUrls.filter((url) => url !== current.imageUrl);
    return { imageUrls, imageUrl: pickFallbackMain(current, imageUrls) };
  }
  if (current.imageUrls.includes(imageUrl)) return { ...current, imageUrl };
  const mainAt = current.imageUrl ? current.imageUrls.indexOf(current.imageUrl) : -1;
  const imageUrls =
    mainAt >= 0 ? current.imageUrls.map((url, i) => (i === mainAt ? imageUrl : url)) : [...current.imageUrls, imageUrl];
  assertValidList(imageUrls);
  return { imageUrls, imageUrl };
};

/**
 * The gallery after a create or update. Rules: at most MAX_PHOTOS, no
 * duplicates, the main photo must be one of the list; a list sent without a
 * main keeps the current main, or the photo after a removed main, or the first.
 */
export const resolveDishPhotos = (current: DishPhotos, change: DishPhotosChange): DishPhotos => {
  if (change.imageUrls === undefined || change.imageUrls === null) {
    return change.imageUrl === undefined ? current : applyMainOnly(current, change.imageUrl);
  }
  const imageUrls = change.imageUrls;
  assertValidList(imageUrls);
  if (change.imageUrl) {
    if (!imageUrls.includes(change.imageUrl)) throw new BadRequestException(DISH_MESSAGES.MAIN_PHOTO_NOT_IN_PHOTOS);
    return { imageUrls, imageUrl: change.imageUrl };
  }
  return { imageUrls, imageUrl: pickFallbackMain(current, imageUrls) };
};

// URLs of `next` that are not stored yet: only those are checked (a legacy URL survives other edits).
export const listNewPhotoUrls = (current: DishPhotos, next: DishPhotos): string[] =>
  next.imageUrls.filter((url) => !current.imageUrls.includes(url));

// The public menu shows the main photo first, then the rest in the owner's order.
export const orderMainFirst = ({ imageUrl, imageUrls }: DishPhotos): string[] =>
  imageUrl ? [imageUrl, ...imageUrls.filter((url) => url !== imageUrl)] : imageUrls;
