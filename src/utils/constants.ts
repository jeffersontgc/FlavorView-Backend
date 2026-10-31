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
  // Hex SHA-256 of a refresh token.
  TOKEN_HASH: 64,
  IP_ADDRESS: 64,
  USER_AGENT: 512,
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
} as const;

// Characters of the uuid appended to a generated slug that is already taken.
export const SLUG_SUFFIX_LENGTH = 6;

// Version of the uuids the API generates (uuidv4) and accepts as arguments.
export const UUID_VERSION = '4';

// Largest value of a Postgres `integer` column (sort_order).
export const INTEGER_COLUMN_MAX = 2_147_483_647;

export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_TAKE: 20,
  MAX_TAKE: 100,
} as const;

// Restaurants shown as "latest" in the root dashboard.
export const LATEST_RESTAURANTS_LIMIT = 5;

// Dishes shown as "recently edited" in the owner panel.
export const RECENT_DISHES_LIMIT = 5;

// Same answer for an unknown, disabled or deleted restaurant: nothing to reveal.
export const MENU_MESSAGES = {
  NOT_FOUND: 'Menu not found',
} as const;

// Position of the first element of an ordered list (categories, dishes...).
export const FIRST_SORT_ORDER = 0;

// Largest value numeric(12, 2) stores (prices).
export const MONEY_MAX = 9_999_999_999.99;

export const DISH_LIMITS = {
  MAX_OPTIONS_PER_DISH: 20,
  MAX_ITEMS_PER_OPTION: 50,
} as const;

// Public URL of a 3D model: the file extension tells the viewer the format.
export const MODEL_URL_PATTERNS = {
  GLB: /\.glb(?:[?#].*)?$/i,
  USDZ: /\.usdz(?:[?#].*)?$/i,
} as const;

export const DISH_MESSAGES = {
  NOT_FOUND: 'Dish not found',
  SLUG_TAKEN: 'Slug already in use by another dish of this category',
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
 * - GLOBAL: every request, per client IP (GqlThrottlerGuard).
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
