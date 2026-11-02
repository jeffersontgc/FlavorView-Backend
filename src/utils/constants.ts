export const GRAPHQL_PATH = '/graphql';

export const GRAPHQL_LIMITS = {
  // Deepest selection (nested fields, fragments expanded) an operation may have.
  MAX_DEPTH: 10,
  // Budget of graphql-query-complexity: one point per selected field unless the
  // field declares its own `complexity`.
  MAX_COMPLEXITY: 1000,
  COST_ERROR_CODE: 'GRAPHQL_VALIDATION_FAILED',
  INTERNAL_ERROR_CODE: 'INTERNAL_SERVER_ERROR',
  GENERIC_ERROR_MESSAGE: 'Internal server error',
} as const;

export const PRODUCTION_ENV_NAMES: readonly string[] = ['production', 'prod'];

export const DEFAULT_PORT = 3000;

// Public liveness probe (Render's health check path).
export const HEALTH_PATH = 'health';
export const HEALTH_STATUS_OK = 'ok';

export const DB_POOL = {
  // Every API replica opens its own pool: replicas × MAX must stay under the
  // server's `max_connections`. DB_POOL_MAX overrides it per environment.
  DEFAULT_MAX: 10,
  CONNECTION_TIMEOUT_MS: 5_000,
  IDLE_TIMEOUT_MS: 30_000,
  // Postgres aborts a statement running longer than this (frees the slot).
  STATEMENT_TIMEOUT_MS: 15_000,
  // Ends a session left idle inside a transaction (a leaked query runner),
  // which releases its locks and pool slot.
  IDLE_IN_TRANSACTION_TIMEOUT_MS: 30_000,
  // Tells this app's sessions apart in pg_stat_activity.
  APPLICATION_NAME: 'web-be',
} as const;

export const DB_SLOW_QUERY_THRESHOLD_MS = 2_000;

export const DB_CONNECTION_RETRY = {
  ATTEMPTS: 10,
  DELAY_MS: 3_000,
} as const;

export const MIGRATIONS_TABLE_NAME = 'migrations';

// Column sizes shared by the entities (and mirrored by their migrations).
export const COLUMN_LENGTH = {
  NAME: 150,
  SLUG: 160,
  PERSON_NAME: 100,
  EMAIL: 255,
  PASSWORD_HASH: 255,
  URL: 2048,
  LOCATION: 100,
  PHONE: 30,
  // '#' + six hex digits.
  HEX_COLOR: 7,
  CURRENCY_CODE: 3,
  ROLE_VALUE: 50,
  EVENT_TYPE: 50,
  // Lucide icon name of a category.
  ICON: 40,
  // Hex SHA-256 of a refresh token.
  TOKEN_HASH: 64,
  IP_ADDRESS: 64,
  USER_AGENT: 512,
  // 802.11: an SSID is at most 32 characters, a WPA passphrase at most 63.
  WIFI_SSID: 32,
  WIFI_PASSWORD: 63,
} as const;

// Bcrypt cost factor of every password hash.
export const PASSWORD_HASH_ROUNDS = 12;

export const MONEY_COLUMN = { precision: 12, scale: 2 } as const;

export const EXCHANGE_RATE_COLUMN = { precision: 12, scale: 4 } as const;

// Largest value numeric(12, 4) stores.
export const EXCHANGE_RATE_MAX = 99_999_999.9999;

export const RESTAURANT_MESSAGES = {
  NOT_FOUND: 'Restaurant not found',
  SLUG_TAKEN: 'Slug already in use by another restaurant',
  CURRENCY_NOT_SUPPORTED:
    'The main currency must be one of the supported currencies',
  IMAGE_URL_NOT_ALLOWED:
    'Logo and cover URLs must use https or point to the FlavorView file storage',
} as const;

// Characters of the uuid appended to a generated slug that is already taken.
export const SLUG_SUFFIX_LENGTH = 6;

// Version of the uuids the API generates (uuidv4) and accepts as arguments.
export const UUID_VERSION = '4';

// Most 3D (AR) dishes root can grant a restaurant.
export const AR_DISHES_LIMIT_MAX = 500;

// Largest value of a Postgres `integer` column (sort_order).
export const INTEGER_COLUMN_MAX = 2_147_483_647;

export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_TAKE: 20,
  MAX_TAKE: 100,
} as const;

// Guests' Wi-Fi of the table card. WPA passphrases: 8-63 characters. WEP keys: 5 or 13 characters (40/104-bit),
// or the same keys written as 10 or 26 hex digits.
export const WIFI_LIMITS = {
  SSID_MIN: 1,
  WPA_PASSWORD_MIN: 8,
  WEP_TEXT_LENGTHS: [5, 13],
  WEP_HEX_LENGTHS: [10, 26],
} as const;

export const WIFI_MESSAGES = {
  PASSWORD_INVALID:
    'password must be 8-63 characters for WPA, 5 or 13 characters (or 10 or 26 hex digits) for WEP, and empty for NONE',
} as const;

// Restaurants shown as "latest" in the root dashboard.
export const LATEST_RESTAURANTS_LIMIT = 5;

// Dishes shown as "recently edited" in the owner panel.
export const RECENT_DISHES_LIMIT = 5;

// Unknown or deleted restaurant: NOT_FOUND. Switched off: UNAVAILABLE, with no restaurant data.
export const MENU_MESSAGES = {
  NOT_FOUND: 'Menu not found',
  UNAVAILABLE: 'Menu unavailable',
  INVALID_PREVIEW_TOKEN: 'Invalid or expired preview link',
} as const;

// Machine-readable `extensions.code` of the public menu errors, mapped to Spanish copy by the web app.
export const MENU_ERROR_CODES = {
  UNAVAILABLE: 'MENU_UNAVAILABLE',
} as const;

/**
 * Index of the public menus (the web app's sitemap.xml):
 * - MAX_REFS caps one answer far below the 50,000 URLs a sitemap file takes;
 * - CACHE_TTL_MS: the list is shared by every caller and kept in memory, a
 *   new or switched-off menu shows up within that time;
 * - THROTTLE: a crawler-facing listing, tighter than the global limit.
 */
export const PUBLIC_MENU_INDEX = {
  MAX_REFS: 5000,
  CACHE_TTL_MS: 5 * 60_000,
  THROTTLE: { limit: 30, ttl: 60_000 },
} as const;

// Owner's menu-preview link: a short-lived JWT the web app sends back to `menuPreview`.
export const MENU_PREVIEW_TOKEN = {
  AUDIENCE: 'menu-preview',
  TTL: '15m',
} as const;

// Views of the last N days decide the featured dish of the `impacto` template.
export const FEATURED_DISH_WINDOW_DAYS = 30;

export const MS_PER_DAY = 86_400_000;

// Position of the first element of an ordered list (categories, dishes...).
export const FIRST_SORT_ORDER = 0;

// Largest value numeric(12, 2) stores (prices).
export const MONEY_MAX = 9_999_999_999.99;

export const DISH_LIMITS = {
  MAX_OPTIONS_PER_DISH: 20,
  MAX_ITEMS_PER_OPTION: 50,
  // Photos of the dish gallery; one of them is the main photo (`image_url`).
  MAX_PHOTOS: 5,
} as const;

// Images and models may also come from our own storage, which is plain http on localhost in development:
// the services then check that a non-https URL is under the storage base (FileStorage.isPublicUrl).
export const STORED_OR_HTTPS_URL = {
  protocols: ['https', 'http'],
  require_protocol: true,
  require_tld: false,
};

// Public URL of a 3D model: the file extension tells the viewer the format.
export const MODEL_URL_PATTERNS = {
  GLB: /\.glb(?:[?#].*)?$/i,
  USDZ: /\.usdz(?:[?#].*)?$/i,
} as const;

export const DISH_MESSAGES = {
  NOT_FOUND: 'Dish not found',
  SLUG_TAKEN: 'Slug already in use by another dish of this category',
  MODEL_URL_NOT_ALLOWED:
    'Model URLs must use https or point to the FlavorView file storage',
  PHOTO_URL_NOT_ALLOWED:
    'Photo URLs must use https or point to the FlavorView file storage',
  TOO_MANY_PHOTOS: `A dish has at most ${DISH_LIMITS.MAX_PHOTOS} photos`,
  DUPLICATE_PHOTOS: 'A photo appears more than once',
  MAIN_PHOTO_NOT_IN_PHOTOS:
    'The main photo (imageUrl) must be one of imageUrls',
  // Optimistic concurrency: the form was rendered from an older version of the dish
  CHANGED_SINCE_READ: 'The dish changed since it was read',
} as const;

export const DISH_OPTION_MESSAGES = {
  NOT_FOUND: 'Dish option not found',
  MIN_ABOVE_MAX: 'minSelections cannot be greater than maxSelections',
  REQUIRED_WITHOUT_MIN: 'A required option needs minSelections of at least 1',
  MIN_WITHOUT_REQUIRED: 'An option with minSelections above 0 must be required',
} as const;

export const DISH_OPTION_ITEM_MESSAGES = {
  NOT_FOUND: 'Dish option item not found',
} as const;

export const CATEGORY_MESSAGES = {
  NOT_FOUND: 'Category not found',
  SLUG_TAKEN: 'Slug already in use by another category of this restaurant',
} as const;

/**
 * JWT sessions.
 * - Access token: short lived, signed with ACCESS_TOKEN_SECRET; carries the
 *   session (`sid`), so signing out or revoking the session ends it at once.
 * - Refresh token: signed with REFRESH_TOKEN_SECRET, stored only as a SHA-256
 *   hash in user_sessions and rotated on every refresh. A session never
 *   outlives the REFRESH_TOKEN_EXPIRATION counted from the sign-in.
 * - ALGORITHM is the only one signed and accepted: every verify pins it.
 */
export const AUTH_TOKENS = {
  ALGORITHM: 'HS256',
  ISSUER: 'web-be',
  AUDIENCE: 'web-be',
  // An already rotated refresh token presented again means it was copied:
  // the session is revoked. Within this window after a rotation it is only
  // refused, since two tabs refreshing at once send the same token.
  REUSE_GRACE_MS: 10_000,
} as const;

export const AUTH_COOKIES = {
  ACCESS_TOKEN: 'access_token',
  REFRESH_TOKEN: 'refresh_token',
} as const;

// bcrypt only reads the first 72 bytes; longer input is refused up front.
export const PASSWORD_MAX_LENGTH = 72;

// New passwords: at least this long, with a lower-case letter, an upper-case
// letter and a number. Sign-in never checks it (older passwords keep working).
export const PASSWORD_POLICY = {
  minLength: 12,
  minLowercase: 1,
  minUppercase: 1,
  minNumbers: 1,
  minSymbols: 0,
} as const;

export const USER_MESSAGES = {
  NOT_FOUND: 'User not found',
  EMAIL_TAKEN: 'Email already in use',
  ROLE_NOT_SEEDED: 'Role "owner" not found: run the seeders',
  ONLY_OWNERS: 'Only owner accounts can be deactivated or activated',
} as const;

/**
 * Rate limits (TTL in ms).
 * - GLOBAL: every request (GlobalThrottlerGuard): per user when the access
 *   token is valid, per client IP otherwise.
 * - The auth throttlers (AuthThrottlerGuard) only run on the auth mutations:
 *   IDENTITY pairs the client IP with the targeted account (email or refresh
 *   token hash), so one source cannot keep guessing one account; IP bounds
 *   one source spraying many accounts.
 */
export const THROTTLE_LIMITS = {
  GLOBAL: { name: 'default', limit: 300, ttl: 60_000 },
  SIGN_IN_IDENTITY: { limit: 500, ttl: 900_000 },
  SIGN_IN_IP: { limit: 20, ttl: 60_000 },
  REFRESH_IDENTITY: { limit: 30, ttl: 60_000 },
  REFRESH_IP: { limit: 60, ttl: 60_000 },
} as const;

// Calls from our own servers (the admin and console BFFs): the secret proves
// the sender, so its X-Forwarded-For (the end user's IP) can be trusted.
export const INTERNAL_CALL_HEADERS = {
  SECRET: 'x-fv-internal',
  FORWARDED_FOR: 'x-forwarded-for',
} as const;

// Throttler keys: a signed-in user is counted on its own, anyone else per IP.
export const THROTTLE_TRACKER_PREFIX = {
  USER: 'user-',
  IP: 'ip-',
} as const;

export const AUTH_THROTTLERS = {
  IDENTITY: 'auth-identity',
  IP: 'auth-ip',
} as const;

// Errors never say whether the email exists or which check failed first.
export const AUTH_MESSAGES = {
  INVALID_CREDENTIALS: 'Email or password are invalid',
  ACCOUNT_INACTIVE: 'User not active',
  RESTAURANT_INACTIVE: 'Restaurant not active',
  INVALID_SESSION: 'Invalid session',
  UNDECLARED_HANDLER: 'Access to this operation is not declared',
  ROLE_NOT_ALLOWED: 'Your role cannot perform this operation',
} as const;

export const SCAN_PHOTO = {
  MAX_INDEX: 149,
  MAX_BYTES: 4 * 1024 * 1024,
  // Capture photos per scan; one file per index.
  FIELD_NAME: 'photo',
  CONTENT_TYPE: 'image/jpeg',
} as const;

export const SCAN_PHOTO_THROTTLER = 'scan-photos';

// Per user, not per IP: owners on the same restaurant Wi-Fi do not share it.
export const SCAN_PHOTO_THROTTLE = { limit: 200, ttl: 60_000 } as const;

export const DISH_SCAN_MESSAGES = {
  NOT_FOUND: 'Dish scan not found',
  NOT_ACCEPTING_PHOTOS: 'The scan is not accepting photos',
  NOT_A_JPEG: 'The photo must be a JPEG image',
  PHOTO_REQUIRED: 'A photo file is required',
  AR_INACTIVE: '3D dishes are not active for this restaurant',
  AR_LIMIT_REACHED: 'The restaurant reached its limit of 3D dishes',
  DISH_SCAN_LIMIT: 'This dish already has the maximum number of scans sent',
  NOT_ENOUGH_PHOTOS: 'The scan needs more photos',
  NOT_SUBMITTABLE: 'The scan can no longer be submitted',
  NOT_READY: 'Only a ready scan can be applied',
  NOT_DISCARDABLE: 'The scan cannot be discarded in its current status',
} as const;

// Machine-readable `extensions.code` of the scan errors, mapped to Spanish copy by the admin.
export const DISH_SCAN_ERROR_CODES = {
  AR_INACTIVE: 'AR_INACTIVE',
  AR_LIMIT_REACHED: 'AR_LIMIT_REACHED',
  DISH_SCAN_LIMIT: 'DISH_SCAN_LIMIT',
  NOT_ENOUGH_PHOTOS: 'NOT_ENOUGH_PHOTOS',
  NOT_SUBMITTABLE: 'DISH_SCAN_NOT_SUBMITTABLE',
  NOT_READY: 'DISH_SCAN_NOT_READY',
  NOT_DISCARDABLE: 'DISH_SCAN_NOT_DISCARDABLE',
} as const;

export const DISH_SCAN_LIMITS = {
  // KIRI floor.
  MIN_PHOTOS: 20,
  // Scans sent to KIRI per dish (discarded ones included).
  MAX_SUBMITTED_PER_DISH: 3,
  MIN_PLATE_DIAMETER_CM: 10,
  MAX_PLATE_DIAMETER_CM: 60,
  MAX_COVERAGE_PERCENT: 100,
  // Newest scans listed per dish.
  MAX_LISTED_PER_DISH: 50,
  // Scan notices shown on the owner's home (one per dish).
  MAX_NOTICES: 20,
} as const;

// Postgres error code of a unique violation.
export const PG_UNIQUE_VIOLATION = '23505';

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

// Postgres-backed scan worker (src/dish-scans/worker).
export const DISH_SCAN_WORKER = {
  TICK_MS: 5 * SECOND_MS,
  // Scans claimed per tick and per process (SCAN_WORKER_CLAIM_BATCH_SIZE).
  CLAIM_BATCH_SIZE: 3,
  // A claimed scan is invisible to other workers this long (also the crash
  // recovery delay). Longer than any single provider call.
  LOCK_SECONDS: 120,
  // Status poll while the provider reconstructs (the webhook only shortens it).
  POLL_INTERVAL_MS: 15 * SECOND_MS,
  // Per step (create job, poll, download + optimize); reset on each new step.
  MAX_ATTEMPTS_PER_STEP: 5,
  RETRY_BASE_DELAY_MS: 10 * SECOND_MS,
  RETRY_MAX_DELAY_MS: 10 * MINUTE_MS,
  PROCESSING_TIMEOUT_MS: 2 * HOUR_MS,
} as const;

// "Pintando texturas" (step 3) of the processing screen: from this provider
// progress, or after this long processing when the provider reports none.
// KIRI reports no progress; a real 64-photo job took ~2 min (Task 10), so half of it.
export const SCAN_TEXTURE_STAGE = {
  MIN_PROGRESS: 50,
  MIN_ELAPSED_MS: 1 * MINUTE_MS,
} as const;

export const PROGRESS_MAX = 100;

// Timeouts of the provider HTTP calls.
export const PHOTOGRAMMETRY_TIMEOUTS_MS = {
  UPLOAD: 60 * SECOND_MS,
  STATUS: 15 * SECOND_MS,
  // Fetching the model zip from the signed link.
  DOWNLOAD: 60 * SECOND_MS,
} as const;

// `dish_scans.failure_reason`: shown to the owner as is, so in Spanish.
export const DISH_SCAN_FAILURE_REASONS = {
  PROVIDER_FAILED:
    'KIRI no pudo crear el modelo con estas fotos. Intenta de nuevo con más luz y moviéndote más despacio.',
  PROVIDER_TIMEOUT: 'KIRI tardó demasiado',
  MODEL_EXPIRED:
    'El modelo expiró en KIRI antes de descargarlo. Intenta de nuevo.',
  JOB_NOT_FOUND: 'KIRI no encuentra este trabajo. Intenta de nuevo.',
  NO_CREDITS:
    'No hay créditos de KIRI disponibles. Escríbenos para resolverlo.',
  REJECTED_PHOTOS: 'KIRI rechazó las fotos. Intenta de nuevo.',
  UPLOAD_UNCONFIRMED: 'No pudimos confirmar el envío a KIRI. Intenta de nuevo.',
  PROVIDER_UNAVAILABLE:
    'KIRI no respondió después de varios intentos. Intenta de nuevo más tarde.',
  PROVIDER_AUTH:
    'La conexión con KIRI no está configurada. Escríbenos para resolverlo.',
  MODEL_PROCESSING: 'No pudimos preparar el modelo 3D. Intenta de nuevo.',
  MODEL_TOO_LARGE:
    'El modelo 3D quedó demasiado pesado para verse en el teléfono. Intenta de nuevo con menos fondo alrededor del plato.',
  MODEL_INVALID: 'El modelo que devolvió KIRI está dañado. Intenta de nuevo.',
  DISH_DELETED: 'El plato fue eliminado.',
  PHOTOS_MISSING: 'Faltan fotos del escaneo. Vuelve a escanear el plato.',
} as const;

export const KIRI_WEBHOOK_PATH = 'webhooks/kiri';

export const KIRI_WEBHOOK_MESSAGES = {
  INVALID_SECRET: 'Invalid webhook secret',
} as const;

// Fake photogrammetry provider (PHOTOGRAMMETRY_PROVIDER=fake).
export const FAKE_PHOTOGRAMMETRY = {
  JOB_ID_PREFIX: 'fake',
  // A fake job reports progress for this long, then is done.
  PROCESSING_MS: 20 * SECOND_MS,
} as const;

// Content types of the stored scan models.
export const MODEL_CONTENT_TYPES = {
  glb: 'model/gltf-binary',
  usdz: 'model/vnd.usdz+zip',
} as const;

// Output of the model optimizer and the USDZ converter (spec §6).
export const MODEL_PROCESSING = {
  // Budget of each file (.glb and .usdz).
  MAX_OUTPUT_BYTES: 5 * 1024 * 1024,
  JPEG_QUALITY: 85,
  CENTIMETERS_PER_METER: 100,
  // Attempts, in order, until both files fit the budget: texture size first,
  // then the share of the mesh vertices kept by the simplifier.
  BUDGET_STEPS: [
    { maxTextureSizePx: 2048, keptVertexRatio: 1 },
    { maxTextureSizePx: 1024, keptVertexRatio: 1 },
    { maxTextureSizePx: 1024, keptVertexRatio: 0.5 },
    { maxTextureSizePx: 1024, keptVertexRatio: 0.25 },
    { maxTextureSizePx: 1024, keptVertexRatio: 0.125 },
  ],
  // Simplifier error limit, as a fraction of the mesh radius (1% of a 27 cm
  // plate is about 1.4 mm).
  SIMPLIFY_MAX_ERROR: 0.01,
  // The .usdz cannot use Draco: raw geometry plus textures, with headroom
  // for the USD metadata and the zip.
  USDZ_OVERHEAD_FACTOR: 1.1,
  // Running the Python USD packager.
  USD_PACKAGER_TIMEOUT_MS: 2 * MINUTE_MS,
  USD_PROBE_TIMEOUT_MS: 30 * SECOND_MS,
  USD_PACKAGER_MAX_OUTPUT_BYTES: 1024 * 1024,
  // Default worker threads for the CPU-heavy steps (MODEL_WORKER_MAX_CONCURRENT_JOBS).
  // With 2 at a time and these timeouts, a scan waiting for a slot stays inside its 2 min lease.
  WORKER_MAX_CONCURRENT_JOBS: 2,
  WORKER_OPTIMIZE_TIMEOUT_MS: 90 * SECOND_MS,
  WORKER_USD_SOURCE_TIMEOUT_MS: 60 * SECOND_MS,
  // A runaway model exhausts the worker's heap, not the API's (MODEL_WORKER_MAX_HEAP_MB).
  WORKER_MAX_HEAP_MB: 2048,
} as const;

/**
 * Restaurant images (logo, cover, dish photos) uploaded through POST /uploads/images.
 * - MAX_BYTES: the raw file (multer answers 413 above it). The admin crops and
 *   encodes in the browser, so only the no-JS path sends originals this large.
 * - MAX_INPUT_PIXELS: refuses decompression bombs before sharp allocates them
 *   (a 48 MP phone photo still fits).
 * - Every stored image is WebP at exactly its kind's size (IMAGE_UPLOAD_SIZES).
 */
export const IMAGE_UPLOAD = {
  MAX_BYTES: 10 * 1024 * 1024,
  MAX_INPUT_PIXELS: 50_000_000,
  FIELD_NAME: 'file',
  CONTENT_TYPE: 'image/webp',
  EXTENSION: 'webp',
  WEBP_QUALITY: 82,
} as const;

// Mirrors web-fe packages/utils/restaurant-image-specs.ts (the single source the forms show).
export const IMAGE_UPLOAD_SIZES = {
  logo: { width: 1024, height: 1024 },
  cover: { width: 1920, height: 1080 },
  dish: { width: 1600, height: 1200 },
} as const;

export const IMAGE_UPLOAD_THROTTLER = 'image-uploads';

// Per user: owners behind one admin server do not share it.
export const IMAGE_UPLOAD_THROTTLE = { limit: 30, ttl: 60_000 } as const;

export const IMAGE_UPLOAD_MESSAGES = {
  FILE_REQUIRED: 'An image file is required',
  TOO_LARGE: `The image must be at most ${IMAGE_UPLOAD.MAX_BYTES / (1024 * 1024)} MB`,
  UNSUPPORTED_FORMAT: 'The image must be a JPEG, PNG or WebP file',
  FORMAT_MISMATCH: 'The file content does not match its declared type',
  UNREADABLE: 'The image could not be read',
  RESTAURANT_REQUIRED: 'restaurantUuid is required',
  OTHER_RESTAURANT: 'Owners can only upload images for their own restaurant',
  NO_RESTAURANT: 'The account has no restaurant',
} as const;

// Lucide icon names a category may use; they must also exist in the web app's icon registry.
export const CATEGORY_ICONS = [
  'utensils',
  'salad',
  'soup',
  'beef',
  'drumstick',
  'fish',
  'shrimp',
  'pizza',
  'sandwich',
  'egg-fried',
  'croissant',
  'cake-slice',
  'ice-cream-cone',
  'cookie',
  'coffee',
  'cup-soda',
  'wine',
  'beer',
  'martini',
  'citrus',
] as const;

export const DISH_VIEWED_EVENT = 'analytics.dish-viewed';

export const DISH_VIEW_THROTTLER = 'dish-views';

// Per IP: a diner opens a few dishes per visit; the limit only stops floods.
export const DISH_VIEW_THROTTLE = { limit: 60, ttl: 60_000 } as const;

export const DISH_VIEW_PLATFORMS = ['ios', 'android', 'other'] as const;
