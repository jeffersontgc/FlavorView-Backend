import { registerAs } from '@nestjs/config';

// Credentials of the platform's first `root` user, read only by the seeders
// (called directly, outside Nest). They live in .env, never in the code.
export const rootUserConfig = registerAs('rootUser', () => ({
  email: process.env.ROOT_USER_EMAIL?.trim().toLowerCase() ?? '',
  password: process.env.ROOT_USER_PASSWORD ?? '',
  firstName: process.env.ROOT_USER_FIRST_NAME?.trim() ?? '',
  lastName: process.env.ROOT_USER_LAST_NAME?.trim() ?? '',
}));

export type RootUserConfig = ReturnType<typeof rootUserConfig>;
