import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { EntityManager, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import type { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RolesService } from '../../roles/services/roles.service.js';
import { PASSWORD_HASH_ROUNDS, USER_MESSAGES } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import type { CreateOwnerInput } from '../dto/create-owner.input.js';
import { User } from '../users.entity.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly rolesService: RolesService,
  ) {}

  /**
   * The user of a sign-in, with its password hash (never selected otherwise),
   * role and restaurant. Soft-deleted users are not found.
   */
  findForSignIn(email: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.restaurant', 'restaurant')
      .where('user.email = :email', { email })
      .getOne();
  }

  findProfile(id: number): Promise<User | null> {
    return this.userRepository.findOne({
      where: { id },
      relations: { role: true, restaurant: true },
    });
  }

  async updateLastLogin(id: number, lastLoginAt: Date): Promise<void> {
    await this.userRepository.update({ id }, { lastLoginAt });
  }

  /**
   * Creates the `owner` account of a restaurant. Runs on the caller's
   * transaction when a manager is given (createRestaurant creates both or
   * neither), on its own otherwise.
   */
  async createOwner(
    args: CreateOwnerInput,
    restaurant: Pick<Restaurant, 'id'>,
    manager: EntityManager = this.userRepository.manager,
  ): Promise<User> {
    const userRepository = manager.getRepository(User);
    if (await userRepository.exists({ where: { email: args.email } })) {
      throw new ConflictException(USER_MESSAGES.EMAIL_TAKEN);
    }
    const ownerRole = await this.rolesService.findByValue(Role.OWNER);
    if (!ownerRole) {
      throw new InternalServerErrorException(USER_MESSAGES.ROLE_NOT_SEEDED);
    }

    const owner = userRepository.create({
      uuid: uuidv4(),
      roleId: ownerRole.id,
      restaurantId: restaurant.id,
      firstName: args.firstName,
      lastName: args.lastName,
      email: args.email,
      passwordHash: await bcrypt.hash(args.password, PASSWORD_HASH_ROUNDS),
    });
    return userRepository.save(owner);
  }

  /**
   * Deactivates (or reactivates) an owner account. A deactivated user cannot
   * sign in, and its open sessions stop working on the next request
   * (AuthService re-reads `is_active` every time). Root accounts are refused:
   * the console must never lock itself out. Idempotent.
   */
  async setOwnerActive(
    uuid: string,
    isActive: boolean,
    manager: EntityManager = this.userRepository.manager,
  ): Promise<User> {
    const userRepository = manager.getRepository(User);
    const user = await userRepository.findOne({ where: { uuid }, relations: { role: true } });
    if (!user) throw new NotFoundException(USER_MESSAGES.NOT_FOUND);
    if (user.role?.value !== Role.OWNER) {
      throw new BadRequestException(USER_MESSAGES.ONLY_OWNERS);
    }

    if (user.isActive !== isActive) {
      await userRepository.update({ id: user.id }, { isActive });
      user.isActive = isActive;
    }
    return user;
  }
}
