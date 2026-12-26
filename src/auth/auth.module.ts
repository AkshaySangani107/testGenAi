import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivateController } from './activate.controller';
import { AuthController } from './auth.controller';
import { AuthEvent } from './entities/auth-event.entity';
import { DeviceAuthorization } from './entities/device-authorization.entity';
import { PersonalAccessToken } from './entities/personal-access-token.entity';
import { Session } from './entities/session.entity';
import { User } from './entities/user.entity';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { OAuthProvidersService } from './oauth/oauth-providers.service';
import { AuthService } from './services/auth.service';
import { DeviceFlowService } from './services/device-flow.service';
import { TokenService } from './services/token.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      DeviceAuthorization,
      Session,
      AuthEvent,
      PersonalAccessToken,
    ]),
  ],
  controllers: [AuthController, ActivateController],
  providers: [
    TokenService,
    DeviceFlowService,
    AuthService,
    OAuthProvidersService,
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [TokenService, AuthService, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
