import { registerEnumType } from '@nestjs/graphql';

// `dish_scans.status`: lifecycle of a 3D scan of a dish.
export enum DishScanStatus {
  CAPTURING = 'capturing',
  UPLOADING = 'uploading',
  QUEUED = 'queued',
  PROCESSING = 'processing',
  OPTIMIZING = 'optimizing',
  READY = 'ready',
  FAILED = 'failed',
  APPLIED = 'applied',
  DISCARDED = 'discarded',
}

registerEnumType(DishScanStatus, { name: 'DishScanStatus' });

// At most one scan per dish may be in one of these.
export const ACTIVE_DISH_SCAN_STATUSES = [
  DishScanStatus.CAPTURING,
  DishScanStatus.UPLOADING,
  DishScanStatus.QUEUED,
  DishScanStatus.PROCESSING,
  DishScanStatus.OPTIMIZING,
] as const;

// Statuses in which the owner may still upload photos.
export const PHOTO_UPLOAD_STATUSES = [
  DishScanStatus.CAPTURING,
  DishScanStatus.UPLOADING,
] as const;

// Ring of the capture guide a photo belongs to.
export enum ScanRing {
  LOW = 'low',
  MID = 'mid',
  TOP = 'top',
}

// Steps run by the scan worker (src/dish-scans/worker).
export const WORKER_DISH_SCAN_STATUSES = [
  DishScanStatus.QUEUED,
  DishScanStatus.PROCESSING,
  DishScanStatus.OPTIMIZING,
] as const;

// A dish's newest scan in one of these is shown on the owner's home.
export const NOTICE_DISH_SCAN_STATUSES = [
  DishScanStatus.QUEUED,
  DishScanStatus.PROCESSING,
  DishScanStatus.OPTIMIZING,
  DishScanStatus.READY,
] as const;
