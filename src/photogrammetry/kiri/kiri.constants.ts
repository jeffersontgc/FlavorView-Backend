// KIRI Engine API, verified against https://docs.kiriengine.app on 2026-10-31.

export const KIRI_API_BASE_URL = 'https://api.kiriengine.app/api/v1/open';

export const KIRI_ENDPOINTS = {
  // POST multipart, https://docs.kiriengine.app/photo-scan/image-upload/
  // -> { code, msg, data: { serialize, calculateType }, ok }
  IMAGE_UPLOAD: '/photo/image',
  // GET ?serialize=, https://docs.kiriengine.app/model/retrieve-3d-model-status/
  // -> { code, msg, data: { serialize, status }, ok }
  MODEL_STATUS: '/model/getStatus',
  // GET ?serialize=, https://docs.kiriengine.app/model/download-3d-models-zipped/
  // -> { code, msg, data: { modelUrl, serialize }, ok }; the link lives 60 min.
  MODEL_ZIP: '/model/getModelZip',
} as const;

// `data.status` of getStatus (https://docs.kiriengine.app/model/retrieve-3d-model-status/).
export const KIRI_MODEL_STATUS = {
  UPLOADING: -1,
  PROCESSING: 0,
  FAILED: 1,
  SUCCESSFUL: 2,
  QUEUING: 3,
  // Models are deleted 3 days after they are made
  // (https://docs.kiriengine.app/asset-retention/).
  EXPIRED: 4,
} as const;

// Body `code` of the HTTP 500 answers (https://docs.kiriengine.app/code-details/).
// Verified live: an unknown serialize answers HTTP 500 with code 2006.
export const KIRI_ERROR_CODES = {
  MODEL_PROCESSING: 2000,
  MODEL_FAILED: 2001,
  MODEL_EXPIRED: 2002,
  STATUS_UNAVAILABLE: 2003,
  EMPTY_PHOTOSET: 2004,
  TOO_MANY_PHOTOS: 2005,
  MODEL_NOT_FOUND: 2006,
  NOT_ENOUGH_PHOTOS: 2007,
  MODEL_QUEUED: 2008,
  INVALID_VIDEO: 2009,
  INVALID_FILE_FORMAT: 2010,
} as const;

// HTTP statuses of https://docs.kiriengine.app/status-code/: 400 bad request,
// 401 bad key, 403 not enough credits, 404 not found, 5xx server error. 429
// is not documented but is treated as a rate limit, like any 5xx.
export const KIRI_HTTP_STATUS = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  NOT_ENOUGH_CREDITS: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR_MIN: 500,
} as const;

// Upload parameters fixed by the plan (Global Constraints): High mesh, 2K
// texture, automatic object masking (separates the plate from the table), no
// texture smoothing, a .glb inside the zip.
export const KIRI_UPLOAD_PARAMS = {
  modelQuality: '0',
  textureQuality: '1',
  isMask: '1',
  textureSmoothing: '0',
  fileFormat: 'glb',
} as const;

export const KIRI_IMAGES_FIELD = 'imagesFiles';
export const KIRI_PHOTO_CONTENT_TYPE = 'image/jpeg';
