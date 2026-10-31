import { Field, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { COLUMN_LENGTH } from '../utils/constants.js';
import { Role as RoleType } from '../utils/roles.js';

@Entity({ name: 'roles' })
@Index('UQ_roles_value', ['value'], { unique: true })
@ObjectType()
export class Role {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_roles' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.ROLE_VALUE })
  @Field(() => RoleType)
  value: RoleType;

  // Label shown in the UI.
  @Column({ type: 'varchar', length: COLUMN_LENGTH.NAME })
  @Field(() => String)
  name: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  @Field(() => Date)
  updatedAt: Date;
}
