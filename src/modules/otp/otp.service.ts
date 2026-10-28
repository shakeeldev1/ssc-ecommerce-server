import { randomInt } from 'node:crypto';
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { IsNull, LessThan, MoreThan, Repository } from 'typeorm';
import { Otp } from '@/modules/otp/entities/otp.entity';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OTP_PROVIDER, OtpProvider } from '@/modules/otp/providers/otp-provider.interface';

const OTP_LENGTH = 6;
const OTP_TTL_MINUTES = 5;
const MAX_VERIFICATION_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60_000;
const BCRYPT_SALT_ROUNDS = 10;

const INVALID_OTP_MESSAGE = 'OTP is invalid or has expired';

@Injectable()
export class OtpService {
  constructor(
    @InjectRepository(Otp)
    private readonly otpRepository: Repository<Otp>,
    @Inject(OTP_PROVIDER)
    private readonly otpProvider: OtpProvider,
  ) {}

  async requestOtp(identifier: string, purpose: OtpPurpose): Promise<void> {
    const latest = await this.otpRepository.findOne({
      where: { identifier, purpose },
      order: { createdAt: 'DESC' },
    });
    if (latest && Date.now() - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
      throw new HttpException(
        'Please wait a minute before requesting another code',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.invalidatePending(identifier, purpose);

    const code = this.generateCode();
    const codeHash = await bcrypt.hash(code, BCRYPT_SALT_ROUNDS);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);

    const otp = this.otpRepository.create({ identifier, codeHash, purpose, expiresAt });
    await this.otpRepository.save(otp);

    try {
      await this.otpProvider.send(identifier, code, purpose);
    } catch (error) {
      // The user never received this code, so it must not stay valid.
      await this.invalidatePending(identifier, purpose);
      throw error;
    }
  }

  async verifyOtp(identifier: string, code: string, purpose: OtpPurpose): Promise<void> {
    const otp = await this.otpRepository.findOne({
      where: { identifier, purpose, consumedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
    });

    if (!otp) {
      throw new BadRequestException(INVALID_OTP_MESSAGE);
    }
    if (otp.attempts >= MAX_VERIFICATION_ATTEMPTS) {
      throw new BadRequestException('Too many attempts, please request a new OTP');
    }

    // Reserve this attempt before comparing, so parallel guesses cannot exceed the limit.
    const reserved = await this.otpRepository.update(
      { id: otp.id, consumedAt: IsNull(), attempts: LessThan(MAX_VERIFICATION_ATTEMPTS) },
      { attempts: () => 'attempts + 1' },
    );
    if (!reserved.affected) {
      throw new BadRequestException(INVALID_OTP_MESSAGE);
    }

    const isMatch = await bcrypt.compare(code, otp.codeHash);
    if (!isMatch) {
      throw new BadRequestException(INVALID_OTP_MESSAGE);
    }

    // Claim the code: of two simultaneous correct submissions, only one may succeed.
    const claimed = await this.otpRepository.update(
      { id: otp.id, consumedAt: IsNull() },
      { consumedAt: new Date() },
    );
    if (!claimed.affected) {
      throw new BadRequestException(INVALID_OTP_MESSAGE);
    }
  }

  private async invalidatePending(identifier: string, purpose: OtpPurpose): Promise<void> {
    await this.otpRepository.update(
      { identifier, purpose, consumedAt: IsNull() },
      { consumedAt: new Date() },
    );
  }

  /** Cryptographically secure: codes must not be predictable from earlier codes. */
  private generateCode(): string {
    return randomInt(0, 10 ** OTP_LENGTH)
      .toString()
      .padStart(OTP_LENGTH, '0');
  }
}
