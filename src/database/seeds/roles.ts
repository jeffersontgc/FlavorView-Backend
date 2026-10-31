import { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { Role } from '../../roles/roles.entity.js';
import { Role as RoleType } from '../../utils/roles.js';

export interface RoleSeed {
  value: RoleType;
  name: string;
}

// The only roles of the platform (see roles-context.md).
export const ROLES_SEED: readonly RoleSeed[] = [
  // Global console: every restaurant and owner account; no restaurant_id.
  { value: RoleType.ROOT, name: 'Súper Administrador' },
  // Panel of one restaurant (restaurant_id required).
  { value: RoleType.OWNER, name: 'Administrador' },
];

const logger = new Logger('RolesSeeder');

/**
 * Idempotent: creates the missing roles and renames the ones whose label
 * changed, so it is safe to run on every deploy. The uuid of an existing role
 * never changes.
 */
export const seedRoles = async (manager: EntityManager): Promise<void> => {
  const roleRepository = manager.getRepository(Role);
  for (const seed of ROLES_SEED) {
    const existingRole = await roleRepository.findOne({
      where: { value: seed.value },
    });
    if (!existingRole) {
      await roleRepository.save(
        roleRepository.create({ uuid: uuidv4(), ...seed }),
      );
      logger.log(`Created role "${seed.value}"`);
      continue;
    }
    if (existingRole.name !== seed.name) {
      await roleRepository.update({ id: existingRole.id }, { name: seed.name });
      logger.log(`Renamed role "${seed.value}" to "${seed.name}"`);
    }
  }
};
