import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { DeviceClientType } from '../entities/device-authorization.entity';

export class CreateDeviceCodeDto {
  @IsIn(['cli', 'vscode'])
  client_type: DeviceClientType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  device_label: string;
}

export class PollDeviceTokenDto {
  @IsString()
  @IsNotEmpty()
  device_code: string;
}

export class RefreshTokenDto {
  @IsString()
  @IsNotEmpty()
  refresh_token: string;
}

export class LogoutDto {
  @IsString()
  @IsOptional()
  refresh_token?: string;
}

export class CreatePatDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;
}
