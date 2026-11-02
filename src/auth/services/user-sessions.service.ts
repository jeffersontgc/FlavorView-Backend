import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { UserSession } from '../user_sessions.entity.js';

export type NewUserSession = Pick<
  UserSession,
  | 'uuid'
  | 'userId'
  | 'refreshTokenHash'
  | 'expiresAt'
  | 'ipAddress'
  | 'userAgent'
>;

@Injectable()
export class UserSessionsService {
  constructor(
    @InjectRepository(UserSession)
    private readonly sessionRepository: Repository<UserSession>,
  ) {}

  create(session: NewUserSession): Promise<UserSession> {
    return this.sessionRepository.save(this.sessionRepository.create(session));
  }

  // One query: the session with what every authenticated request checks.
  findWithUser(uuid: string): Promise<UserSession | null> {
    return this.sessionRepository.findOne({
      where: { uuid },
      relations: { user: { role: true, restaurant: { config: true } } },
    });
  }

  /**
   * Swaps the refresh token hash only if it is still the one that was
   * presented and the session is not revoked. False when a concurrent refresh
   * (or a revocation) got there first.
   */
  async rotateRefreshToken(
    sessionId: number,
    presentedHash: string,
    nextHash: string,
  ): Promise<boolean> {
    const result = await this.sessionRepository.update(
      { id: sessionId, refreshTokenHash: presentedHash, revokedAt: IsNull() },
      { refreshTokenHash: nextHash },
    );
    return result.affected === 1;
  }

  async revoke(sessionId: number, revokedAt: Date): Promise<void> {
    await this.sessionRepository.update(
      { id: sessionId, revokedAt: IsNull() },
      { revokedAt },
    );
  }
}
