import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import type { EntityManager } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { RolesService } from '../../roles/services/roles.service.js';
import { USER_MESSAGES } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { User } from '../users.entity.js';
import { UsersService } from './users.service.js';

const OWNER_ROLE_ID = 2;
const RESTAURANT_ID = 10;

const ownerInput = {
  firstName: 'Ana',
  lastName: 'Pérez',
  email: 'ana@example.com',
  password: 'Owner-Pass-2026',
};

// In-memory users repository with the same contract as Repository<User>.
const buildUsersRepository = (storedUsers: User[]) => ({
  exists: vi.fn(async ({ where }: { where: { email: string } }) =>
    storedUsers.some((user) => user.email === where.email),
  ),
  findOne: vi.fn(async ({ where }: { where: { uuid: string } }) =>
    storedUsers.find((user) => user.uuid === where.uuid) ?? null,
  ),
  update: vi.fn(async ({ id }: { id: number }, data: Partial<User>) => {
    Object.assign(storedUsers.find((user) => user.id === id) ?? {}, data);
  }),
  create: vi.fn((data: Partial<User>) => Object.assign(new User(), data)),
  save: vi.fn(async (user: User) => {
    storedUsers.push(Object.assign(user, { id: storedUsers.length + 1 }));
    return user;
  }),
});

describe('UsersService', () => {
  let usersService: UsersService;
  let storedUsers: User[];
  let defaultManager: EntityManager;
  const rolesService = {
    findByValue: vi.fn(async (value: Role) =>
      value === Role.OWNER ? { id: OWNER_ROLE_ID, value } : null,
    ),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    storedUsers = [];
    const repository = buildUsersRepository(storedUsers);
    defaultManager = { getRepository: () => repository } as unknown as EntityManager;
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: { manager: defaultManager } },
        { provide: RolesService, useValue: rolesService },
      ],
    }).compile();
    usersService = moduleRef.get(UsersService);
  });

  it('creates an owner of the restaurant with a uuid and a bcrypt hash', async () => {
    const owner = await usersService.createOwner(ownerInput, { id: RESTAURANT_ID });

    expect(storedUsers).toEqual([owner]);
    expect(owner).toMatchObject({
      roleId: OWNER_ROLE_ID,
      restaurantId: RESTAURANT_ID,
      firstName: 'Ana',
      email: 'ana@example.com',
    });
    expect(isUuid(owner.uuid)).toBe(true);
    expect(owner.passwordHash).not.toBe(ownerInput.password);
    expect(await bcrypt.compare(ownerInput.password, owner.passwordHash)).toBe(true);
  });

  it('writes through the transaction manager it is given', async () => {
    const transactionUsers: User[] = [];
    const transactionRepository = buildUsersRepository(transactionUsers);
    const transactionManager = { getRepository: () => transactionRepository } as unknown as EntityManager;

    await usersService.createOwner(ownerInput, { id: RESTAURANT_ID }, transactionManager);

    expect(transactionUsers).toHaveLength(1);
    expect(storedUsers).toHaveLength(0);
  });

  it('refuses an email already in use', async () => {
    await usersService.createOwner(ownerInput, { id: RESTAURANT_ID });

    await expect(usersService.createOwner(ownerInput, { id: RESTAURANT_ID })).rejects.toThrow(
      new ConflictException(USER_MESSAGES.EMAIL_TAKEN),
    );
    expect(storedUsers).toHaveLength(1);
  });

  it('fails clearly when the roles were never seeded', async () => {
    rolesService.findByValue.mockResolvedValueOnce(null);

    await expect(usersService.createOwner(ownerInput, { id: RESTAURANT_ID })).rejects.toThrow(
      new InternalServerErrorException(USER_MESSAGES.ROLE_NOT_SEEDED),
    );
  });

  describe('setOwnerActive', () => {
    const givenUser = (role: Role, isActive = true): User => {
      const user = Object.assign(new User(), {
        id: storedUsers.length + 1,
        uuid: uuidv4(),
        isActive,
        restaurantId: role === Role.OWNER ? RESTAURANT_ID : null,
        role: { id: role === Role.OWNER ? OWNER_ROLE_ID : 1, value: role },
      });
      storedUsers.push(user);
      return user;
    };

    it('deactivates and reactivates an owner', async () => {
      const owner = givenUser(Role.OWNER);

      await expect(usersService.setOwnerActive(owner.uuid, false)).resolves.toMatchObject({
        isActive: false,
        restaurantId: RESTAURANT_ID,
      });
      expect(storedUsers[0].isActive).toBe(false);

      await usersService.setOwnerActive(owner.uuid, true);
      expect(storedUsers[0].isActive).toBe(true);
    });

    it('refuses root accounts', async () => {
      const root = givenUser(Role.ROOT);

      await expect(usersService.setOwnerActive(root.uuid, false)).rejects.toThrow(
        new BadRequestException(USER_MESSAGES.ONLY_OWNERS),
      );
      expect(storedUsers[0].isActive).toBe(true);
    });

    it('throws NotFound for an unknown user', async () => {
      await expect(usersService.setOwnerActive(uuidv4(), false)).rejects.toThrow(
        new NotFoundException(USER_MESSAGES.NOT_FOUND),
      );
    });
  });
});
