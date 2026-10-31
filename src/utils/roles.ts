import { registerEnumType } from '@nestjs/graphql';

// `roles.value`: the technical identifier checked in code.
export enum Role {
  ROOT = 'root',
  OWNER = 'owner',
}

// GraphQL name differs from the TS one: `Role` is already the entity type.
registerEnumType(Role, { name: 'RoleValue' });

// Metadata key of the @Roles() decorator.
export const ROLES_KEY = 'roles';
