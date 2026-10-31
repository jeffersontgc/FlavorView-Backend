import type { EntityManager } from 'typeorm';
import { validate as isUuid, version as getUuidVersion, v4 as uuidv4 } from 'uuid';
import { Role } from '../../roles/roles.entity.js';
import { Role as RoleType } from '../../utils/roles.js';
import { ROLES_SEED, seedRoles } from './roles.js';

const UUID_VERSION = 4;

const pickRoleColumns = ({ id, uuid, value, name }: Role) => ({
  id,
  uuid,
  value,
  name,
});

// In-memory stand-in of the roles repository, with the same contract.
const buildManager = (storedRoles: Role[]) => {
  const roleRepository = {
    findOne: vi.fn(async ({ where }: { where: { value: RoleType } }) =>
      storedRoles.find((role) => role.value === where.value) ?? null,
    ),
    create: vi.fn((data: Partial<Role>) => ({ ...data }) as Role),
    save: vi.fn(async (role: Role) => {
      storedRoles.push(Object.assign(role, { id: storedRoles.length + 1 }));
      return role;
    }),
    update: vi.fn(async ({ id }: { id: number }, data: Partial<Role>) => {
      Object.assign(storedRoles.find((role) => role.id === id) ?? {}, data);
    }),
  };
  const manager = {
    getRepository: () => roleRepository,
  } as unknown as EntityManager;
  return { manager, storedRoles };
};

describe('seedRoles', () => {
  it('creates root and owner on an empty table, each with a uuid', async () => {
    const { manager, storedRoles } = buildManager([]);

    await seedRoles(manager);

    expect(storedRoles.map(({ value, name }) => ({ value, name }))).toEqual(
      ROLES_SEED,
    );
    for (const role of storedRoles) {
      expect(isUuid(role.uuid)).toBe(true);
      expect(getUuidVersion(role.uuid)).toBe(UUID_VERSION);
    }
  });

  it('is idempotent: a second run keeps the same rows and uuids', async () => {
    const { manager, storedRoles } = buildManager([]);
    await seedRoles(manager);
    const firstRun = storedRoles.map(pickRoleColumns);

    await seedRoles(manager);

    expect(storedRoles.map(pickRoleColumns)).toEqual(firstRun);
  });

  it('renames an existing role without changing its uuid', async () => {
    const existingUuid = uuidv4();
    const { manager, storedRoles } = buildManager([
      { id: 1, uuid: existingUuid, value: RoleType.ROOT, name: 'Root' } as Role,
    ]);

    await seedRoles(manager);

    expect(storedRoles.find((role) => role.value === RoleType.ROOT)).toMatchObject(
      { uuid: existingUuid, name: 'Súper Administrador' },
    );
    expect(storedRoles).toHaveLength(ROLES_SEED.length);
  });
});
