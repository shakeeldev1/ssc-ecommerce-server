import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CardActivationService } from '@/modules/card-activation/card-activation.service';
import { CardActivationResultDto } from '@/modules/card-activation/dto/card-activation-result.dto';
import { ImportEmailDto } from '@/modules/card-activation/dto/import-email.dto';
import { LinkCardDto } from '@/modules/card-activation/dto/link-card.dto';
import { RequestCardOtpDto } from '@/modules/card-activation/dto/request-card-otp.dto';
import { VerifyAccountImportDto } from '@/modules/card-activation/dto/verify-account-import.dto';
import { VerifyCardActivationDto } from '@/modules/card-activation/dto/verify-card-activation.dto';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';

@ApiTags('card-activation')
@Controller()
export class CardActivationController {
  constructor(private readonly cardActivationService: CardActivationService) {}

  @Public()
  @Post('card-activation/request-otp')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Send an OTP for the given (externally-issued) card number' })
  async requestOtp(@Body() dto: RequestCardOtpDto): Promise<void> {
    await this.cardActivationService.requestOtp(dto.cardNumber);
  }

  @Public()
  @Post('card-activation/verify')
  @ApiOperation({
    summary:
      'Verify a card OTP and activate it, logging the holder in. Depending on the ' +
      '`outcome`, this creates a new account, links the card to an existing one, or ' +
      'reports a card that is already active. For a new account (outcome "created", ' +
      'isPasswordSet false), call POST /auth/set-password next with the returned access token.',
  })
  verify(
    @Body() dto: VerifyCardActivationDto,
    @Req() request: Request,
  ): Promise<CardActivationResultDto> {
    return this.cardActivationService.verifyAndActivate(
      dto.cardNumber,
      dto.code,
      dto.bloodGroup,
      request.ip,
    );
  }

  @Public()
  @Post('card-activation/import/check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Check whether an email can be imported from the issuer (Student Smart Card) ' +
      'account system. Returns importable=true only when the store has no account ' +
      'for that email and the issuer has a holder account for it.',
  })
  checkImport(
    @Body() dto: ImportEmailDto,
  ): Promise<{ importable: boolean; maskedEmail: string | null }> {
    return this.cardActivationService.isImportableEmail(dto.email);
  }

  @Public()
  @Post('card-activation/import/request-otp')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Email a sign-in code to an importable email. No-op (still 204) when the ' +
      'email is not importable, so it cannot be used to probe who has an account.',
  })
  async requestImportOtp(@Body() dto: ImportEmailDto): Promise<void> {
    await this.cardActivationService.requestImportOtp(dto.email);
  }

  @Public()
  @Post('card-activation/import/verify')
  @ApiOperation({
    summary:
      'Verify the sign-in code and import the holder account from the issuer, ' +
      'creating the store account (and linking their active Smart Card, if any) and ' +
      'logging them in. isPasswordSet is false; call POST /auth/set-password next.',
  })
  verifyImport(
    @Body() dto: VerifyAccountImportDto,
    @Req() request: Request,
  ): Promise<CardActivationResultDto> {
    return this.cardActivationService.verifyAndImportAccount(
      dto.email,
      dto.code,
      dto.bloodGroup,
      request.ip,
    );
  }

  @ApiBearerAuth()
  @Roles(UserRole.STUDENT)
  @Post('students/me/card/link')
  @ApiOperation({ summary: 'Link (or re-link) a verified card to the current account' })
  link(@CurrentUser() user: AuthenticatedUser, @Body() dto: LinkCardDto): Promise<SmartCard> {
    return this.cardActivationService.linkToCurrentUser(user.id, dto.cardNumber, dto.code);
  }

  @ApiBearerAuth()
  @Roles(UserRole.STUDENT)
  @Post('students/me/card/renew')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Refresh the current card from the issuer (status, validity dates, school, class, roll number, logo). ' +
      'Card validity is set by the issuing system; SS cannot extend it on its own.',
  })
  renew(@CurrentUser() user: AuthenticatedUser): Promise<SmartCard> {
    return this.cardActivationService.refreshFromIssuer(user.id);
  }
}
