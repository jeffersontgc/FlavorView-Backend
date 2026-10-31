import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module.js';
import { GqlAuthGuard } from './guards/gql-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { AuthResolver } from './resolvers/auth.resolver.js';
import { AuthService } from './services/auth.service.js';
import { UserSessionsService } from './services/user-sessions.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { UserSession } from './user_sessions.entity.js';

@Module({
  imports: [
    PassportModule,
    // No default secret: every sign/verify names its own (access or refresh),
    // so a call that forgets it fails instead of using the wrong one.
    JwtModule.register({}),
    TypeOrmModule.forFeature([UserSession]),
    UsersModule,
  ],
  providers: [
    AuthResolver,
    AuthService,
    UserSessionsService,
    JwtStrategy,
    // Order matters: authentication first, then authorization.
    { provide: APP_GUARD, useClass: GqlAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AuthModule {}
