import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { Response } from 'express';
import type { GraphQLContext } from '../../common/graphql/graphql-module-options.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { appConfig } from '../../config/app.config.js';
import type { AuthUser } from '../../types/auth.js';
import { User } from '../../users/users.entity.js';
import { AUTH_COOKIES, THROTTLE_LIMITS } from '../../utils/constants.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import { SuccessReponse } from '../../utils/success.js';
import { AuthenticatedOnly } from '../decorators/authenticated-only.decorator.js';
import { CurrentUser } from '../decorators/current-user.decorator.js';
import { Public } from '../decorators/public.decorator.js';
import { SignInInput } from '../dto/sign-in.input.js';
import { AuthThrottle } from '../guards/auth-throttler.guard.js';
import { AuthSessionResponse } from '../models/auth-session.model.js';
import { type AuthSession, AuthService } from '../services/auth.service.js';
import { type AuthCookieSettings, clearAuthCookies, setAuthCookies } from '../utils/auth-cookies.js';
import { trackByIpAndEmail, trackByIpAndRefreshCookie } from '../utils/auth-throttle.js';

@Resolver()
export class AuthResolver {
  constructor(
    private readonly authService: AuthService,
    @Inject(appConfig.KEY)
    private readonly app: ConfigType<typeof appConfig>,
  ) {}

  @Public()
  @AuthThrottle(THROTTLE_LIMITS.SIGN_IN_IDENTITY, THROTTLE_LIMITS.SIGN_IN_IP, trackByIpAndEmail)
  @Mutation(() => AuthSessionResponse)
  async signIn(
    @Args('args') args: SignInInput,
    @Context() { req, res }: GraphQLContext,
  ): Promise<AuthSessionResponse> {
    const session = await this.authService.signIn(args, getClientInfo(req));
    return this.respondWithSession(res, session);
  }

  // Reads the refresh token from its httpOnly cookie, never from the body.
  @Public()
  @AuthThrottle(
    THROTTLE_LIMITS.REFRESH_IDENTITY,
    THROTTLE_LIMITS.REFRESH_IP,
    trackByIpAndRefreshCookie,
  )
  @Mutation(() => AuthSessionResponse)
  async refreshSession(@Context() { req, res }: GraphQLContext): Promise<AuthSessionResponse> {
    const session = await this.authService.refresh(req.cookies?.[AUTH_COOKIES.REFRESH_TOKEN]);
    return this.respondWithSession(res, session);
  }

  @AuthenticatedOnly()
  @Mutation(() => SuccessReponse)
  async signOut(
    @CurrentUser() user: AuthUser,
    @Context('res') res: Response,
  ): Promise<SuccessReponse> {
    await this.authService.signOut(user);
    clearAuthCookies(res, this.cookieSettings());
    return { status: RESPONSE_STATUS.OK };
  }

  @AuthenticatedOnly()
  @Query(() => User)
  me(@CurrentUser() user: AuthUser): Promise<User> {
    return this.authService.me(user);
  }

  private respondWithSession(res: Response, session: AuthSession): AuthSessionResponse {
    setAuthCookies(res, session, this.cookieSettings());
    return {
      accessToken: session.accessToken,
      accessTokenExpiresAt: session.accessTokenExpiresAt,
      user: session.user,
    };
  }

  private cookieSettings(): AuthCookieSettings {
    return { domain: this.app.cookieDomain, isProduction: this.app.isProduction };
  }
}
