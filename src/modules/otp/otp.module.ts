import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Configuration } from '@/config/configuration';
import { Otp } from '@/modules/otp/entities/otp.entity';
import { OtpController } from '@/modules/otp/otp.controller';
import { OtpService } from '@/modules/otp/otp.service';
import { createOtpProvider } from '@/modules/otp/providers/otp-provider.factory';
import { OTP_PROVIDER } from '@/modules/otp/providers/otp-provider.interface';

@Module({
  imports: [TypeOrmModule.forFeature([Otp])],
  controllers: [OtpController],
  providers: [
    OtpService,
    {
      provide: OTP_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Configuration, true>) =>
        createOtpProvider(
          config.get('email', { infer: true }),
          config.get('app', { infer: true }).env,
          config.get('brand', { infer: true }),
        ),
    },
  ],
  exports: [OtpService],
})
export class OtpModule {}
