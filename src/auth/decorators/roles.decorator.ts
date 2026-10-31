import { SetMetadata } from '@nestjs/common';
import { type Role, ROLES_KEY } from '../../utils/roles.js';

// The signed-in user's role must be one of these. Read on the handler only.
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
