import bcrypt from 'bcrypt';
import type { EntityManager } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import type { RootUserConfig } from '../../config/root-user.config.js';
import { Role } from '../../roles/roles.entity.js';
import { User } from '../../users/users.entity.js';
import { Role as RoleType } from '../../utils/roles.js';
import { seedRootUser } from './root-user.js';

const ROOT_ROLE_ID = 1;

const config: RootUserConfig = {
  email: 'root@example.com',
  password: 'Correct-horse-9!',
  firstName: 'Ada',
  lastName: 'Lovelace',
};

const buildRootRole = (): Role =>
  ({ id: ROOT_ROLE_ID, uuid: uuidv4(), value: RoleType.ROOT, name: 'Súper Administrador' }) as Role;

// In-memory stand-ins of the users and roles repositories, same contract.
const buildManager = (storedUsers: User[], storedRoles: Role[]) => {
  const userRepository = {
    findOne: vi.fn(async ({ where }: { where: { email: string } }) =>
      storedUsers.find((user) => user.email === where.email) ?? null,
    ),
    create: vi.fn((data: Partial<User>) => Object.assign(new User(), data)),
    save: vi.fn(async (user: User) => {
      storedUsers.push(Object.assign(user, { id: storedUsers.length + 1 }));
      return user;
    }),
  };
  const roleRepository = {
    findOne: vi.fn(async ({ where }: { where: { value: RoleType } }) =>
      storedRoles.find((role) => role.value === where.value) ?? null,
    ),
  };
  return {
    getRepository: (entity: unknown) =>
      entity === User ? userRepository : roleRepository,
  } as unknown as EntityManager;
};

describe('seedRootUser', () => {
  it('creates a root user without restaurant and with a bcrypt hash', async () => {
    const storedUsers: User[] = [];
    await seedRootUser(buildManager(storedUsers, [buildRootRole()]), config);

    expect(storedUsers).toHaveLength(1);
    const [rootUser] = storedUsers;
    expect(rootUser).toMatchObject({
      email: config.email,
      firstName: config.firstName,
      lastName: config.lastName,
      roleId: ROOT_ROLE_ID,
      restaurantId: null,
    });
    expect(isUuid(rootUser.uuid)).toBe(true);
    expect(rootUser.passwordHash).not.toBe(config.password);
    expect(await bcrypt.compare(config.password, rootUser.passwordHash)).toBe(true);
  });

  it('leaves an existing user untouched (no password reset on deploy)', async () => {
    const existingUser = Object.assign(new User(), {
      id: 1,
      email: config.email,
      passwordHash: 'hash-changed-from-the-app',
    });
    const storedUsers = [existingUser];

    await seedRootUser(buildManager(storedUsers, [buildRootRole()]), config);

    expect(storedUsers).toEqual([existingUser]);
    expect(existingUser.passwordHash).toBe('hash-changed-from-the-app');
  });

  it('fails when the root role has not been seeded', async () => {
    await expect(seedRootUser(buildManager([], []), config)).rejects.toThrow(
      'Role "root" not found: run seedRoles first',
    );
  });

  it('fails naming the missing environment variables', async () => {
    await expect(
      seedRootUser(buildManager([], [buildRootRole()]), {
        ...config,
        email: '',
        password: '',
      }),
    ).rejects.toThrow('Missing ROOT_USER_EMAIL, ROOT_USER_PASSWORD');
  });
});
