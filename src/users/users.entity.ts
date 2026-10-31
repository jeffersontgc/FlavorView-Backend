import { Field, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Restaurant } from '../restaurants/restaurants.entity.js';
import { Role } from '../roles/roles.entity.js';
import { COLUMN_LENGTH } from '../utils/constants.js';

@Entity({ name: 'users' })
@Index('IDX_users_role_id', ['roleId'])
// Partial: a soft-deleted user frees its email.
@Index('UQ_users_email', ['email'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@ObjectType()
export class User {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_users' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  // NULL for `root`; required for `owner` (enforced by the users service,
  // the role lives in another table).
  @Column({ name: 'restaurant_id', type: 'integer', nullable: true })
  restaurantId: number | null;

  // A restaurant has exactly one owner: OneToOne makes restaurant_id unique
  // (root users, with NULL, never collide). RESTRICT: removing a restaurant
  // must not silently delete its owner.
  @OneToOne(() => Restaurant, (restaurant) => restaurant.owner, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'restaurant_id',
    foreignKeyConstraintName: 'FK_users_restaurant_id',
  })
  @Field(() => Restaurant, { nullable: true })
  restaurant?: Relation<Restaurant> | null;

  @Column({ name: 'role_id', type: 'integer' })
  roleId: number;

  @ManyToOne(() => Role, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role_id', foreignKeyConstraintName: 'FK_users_role_id' })
  @Field(() => Role, { nullable: true })
  role?: Relation<Role>;

  @Column({ name: 'first_name', type: 'varchar', length: COLUMN_LENGTH.PERSON_NAME })
  @Field(() => String)
  firstName: string;

  @Column({ name: 'last_name', type: 'varchar', length: COLUMN_LENGTH.PERSON_NAME })
  @Field(() => String)
  lastName: string;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.EMAIL })
  @Field(() => String)
  email: string;

  // Bcrypt hash. Not a GraphQL field and left out of every query unless
  // selected explicitly (`addSelect`), so it never leaks by accident.
  @Column({
    name: 'password_hash',
    type: 'varchar',
    length: COLUMN_LENGTH.PASSWORD_HASH,
    select: false,
  })
  passwordHash: string;

  // Set whenever the password changes: tokens issued before it stop working.
  @Column({ name: 'password_changed_at', type: 'timestamptz', nullable: true })
  passwordChangedAt: Date | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  @Field(() => Boolean)
  isActive: boolean;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  @Field(() => Date, { nullable: true })
  lastLoginAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  @Field(() => Date)
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  @Field(() => Date, { nullable: true })
  deletedAt: Date | null;
}
