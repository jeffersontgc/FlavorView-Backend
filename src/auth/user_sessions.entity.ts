import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { User } from '../users/users.entity.js';
import { COLUMN_LENGTH } from '../utils/constants.js';

/**
 * One signed-in device. Access and refresh tokens name it (`sid`), so revoking
 * the row ends both at once. Internal: not exposed through GraphQL.
 */
@Entity({ name: 'user_sessions' })
@Index('IDX_user_sessions_user_id', ['userId'])
export class UserSession {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_user_sessions' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  uuid: string;

  @Column({ name: 'user_id', type: 'integer' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_user_sessions_user_id',
  })
  user?: Relation<User>;

  // SHA-256 of the current refresh token; it changes on every refresh, so an
  // older (stolen) token no longer matches.
  @Column({
    name: 'refresh_token_hash',
    type: 'varchar',
    length: COLUMN_LENGTH.TOKEN_HASH,
  })
  refreshTokenHash: string;

  // Absolute end of the session, fixed at sign-in; refreshing never extends it.
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({
    name: 'ip_address',
    type: 'varchar',
    length: COLUMN_LENGTH.IP_ADDRESS,
    nullable: true,
  })
  ipAddress: string | null;

  @Column({
    name: 'user_agent',
    type: 'varchar',
    length: COLUMN_LENGTH.USER_AGENT,
    nullable: true,
  })
  userAgent: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
