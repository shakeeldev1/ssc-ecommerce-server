import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Configuration } from '@/config/configuration';
import {
  CardProfileOutcome,
  ExternalAccount,
  ExternalCardProfile,
  StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';

/** Maps the issuer's holder type to SS's. Unknown values fall back to student, as before. */
function toExternalHolderType(value: string): ExternalHolderType {
  if (value === 'individual') return ExternalHolderType.INDIVIDUAL;
  if (value === 'employee') return ExternalHolderType.EMPLOYEE;
  return ExternalHolderType.STUDENT;
}

interface ExternalVerifyResponse {
  valid: boolean;
}

interface ExternalAccountResponse {
  email: string;
  fullName: string;
  holderType: 'student' | 'individual' | 'employee';
  contactNumber: string | null;
  bloodGroup: string | null;
  activeCardNumber: string | null;
}

interface ExternalProfileResponse {
  cardNumber: string;
  holderId?: string | null;
  institutionId?: string | null;
  franchiseId?: string | null;
  province?: string | null;
  district?: string | null;
  holderType: 'student' | 'individual' | 'employee';
  /** Issuer's status for the card: 'active' or 'expired' (suspended cards are not returned). */
  cardStatus?: string | null;
  fullName: string;
  email: string | null;
  contactNumber: string | null;
  dateOfBirth: string | null;
  gender: 'male' | 'female' | 'other' | null;
  photoUrl: string | null;
  institutionName: string | null;
  className: string | null;
  issuedAt?: string | null;
  expiresAt?: string | null;
  institutionLogoUrl?: string | null;
  sectionName?: string | null;
  rollNumber?: string | null;
  productVariant?: number | null;
  coverageAmount?: number | null;
  fatherName?: string | null;
  bFormNumber?: string | null;
  cnicNumber?: string | null;
  address?: string | null;
  city?: string | null;
  guardianName?: string | null;
  guardianRelationship?: string | null;
  guardianMobile?: string | null;
  nomineeName?: string | null;
  nomineeRelationship?: string | null;
  nomineeMobile?: string | null;
  institutionAddress?: string | null;
  institutionCity?: string | null;
  institutionContact?: string | null;
  companyName?: string | null;
  designation?: string | null;
  department?: string | null;
  branchLocation?: string | null;
}

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Real integration with the external Student Smart Card system  see
 * EXTERNAL_INTEGRATION_SPEC.md. `baseUrl` must already include that
 * system's own "/api/v1" prefix (e.g. https://api.studentsmartcardpk.com/api/v1).
 *
 * OTP calls go to the API-key-protected `/integrations/ecommerce/...`
 * endpoints (not per-IP throttled, since every SS user shares SS's server
 * IP). If the external system hasn't been upgraded yet (404 on those
 * routes), it falls back to the older public `/cards/...` endpoints.
 */
@Injectable()
export class HttpStudentSyncProvider implements StudentSyncProvider {
  private readonly logger = new Logger(HttpStudentSyncProvider.name);
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(configService: ConfigService<Configuration, true>) {
    const config = configService.get('externalStudentSystem', { infer: true });
    this.baseUrl = config.baseUrl;
    this.apiKey = config.apiKey;
  }

  async requestOtp(cardNumber: string): Promise<void> {
    let response = await this.send(this.integrationUrl(cardNumber, 'request-verification-code'), {
      method: 'POST',
      headers: { 'x-api-key': this.apiKey },
    });
    if (await this.isMissingRoute(response)) {
      response = await this.send(`${this.baseUrl}/cards/request-verification-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardNumber }),
      });
    }

    if (response.ok) {
      return;
    }

    const message = await this.extractErrorMessage(response);
    this.logger.warn(
      `request-verification-code failed for card ${cardNumber}: HTTP ${response.status} ${message ?? ''}`,
    );

    // "Unknown card" and "rejected card" share one response, so callers cannot probe which card
    // numbers exist. The issuer's wording stays in the server log above.
    if (response.status === 404 || response.status === 400) {
      throw new BadRequestException(
        'We could not send a verification code for this card number. Check the number and try again.',
      );
    }
    if (response.status === 429) {
      throw new HttpException(
        message ?? 'Please wait a minute before requesting another code',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    throw new ServiceUnavailableException(
      'The card verification service is temporarily unavailable',
    );
  }

  async verifyOtp(cardNumber: string, code: string): Promise<boolean> {
    let response = await this.send(this.integrationUrl(cardNumber, 'verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': this.apiKey },
      body: JSON.stringify({ code }),
    });
    if (await this.isMissingRoute(response)) {
      response = await this.send(`${this.baseUrl}/cards/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardNumber, code }),
      });
    }

    if (response.ok) {
      const body = (await response.json()) as ExternalVerifyResponse;
      return body.valid === true;
    }

    // 4xx = the external system rejected the input (malformed code, etc.):
    // treat as an invalid code. Anything else is an outage.
    if (response.status >= 400 && response.status < 500 && response.status !== 401) {
      return false;
    }
    this.logger.warn(`verify failed for card ${cardNumber}: HTTP ${response.status}`);
    throw new ServiceUnavailableException(
      'The card verification service is temporarily unavailable. Please try again shortly.',
    );
  }

  async fetchProfile(cardNumber: string): Promise<ExternalCardProfile | null> {
    const outcome = await this.fetchProfileOutcome(cardNumber);
    return outcome.kind === 'profile' ? outcome.profile : null;
  }

  async fetchProfileOutcome(cardNumber: string): Promise<CardProfileOutcome> {
    const response = await this.send(this.integrationUrl(cardNumber, 'profile'), {
      headers: { 'x-api-key': this.apiKey },
    });

    if (response.status === 404) {
      const body = await this.readErrorBody(response);
      const code = body?.errorCode ?? null;
      // Older card systems send no code; that still means "not found", as before.
      if (code === null || code === 'CARD_NOT_FOUND') {
        return { kind: 'not_found' };
      }
      return { kind: 'unavailable', code, message: body?.message ?? 'This card is not active.' };
    }

    if (!response.ok) {
      this.logger.warn(`profile fetch failed for card ${cardNumber}: HTTP ${response.status}`);
      throw new ServiceUnavailableException(
        'Your card was verified, but we could not load its details right now. Please try again shortly.',
      );
    }

    const body = (await response.json()) as ExternalProfileResponse;
    const holderType = toExternalHolderType(body.holderType);
    // School fields belong to student cards only. Individual and employee cards
    // carry the personal fields instead.
    const iSShool = holderType === ExternalHolderType.STUDENT;

    return {
      kind: 'profile',
      profile: {
        cardNumber: body.cardNumber,
        holderType,
        fullName: body.fullName,
        email: body.email,
        contactNumber: body.contactNumber,
        dateOfBirth: body.dateOfBirth,
        gender: body.gender,
        photoUrl: body.photoUrl,
        institutionName: iSShool ? body.institutionName : null,
        className: iSShool ? body.className : null,
        issuedAt: body.issuedAt ?? null,
        expiresAt: body.expiresAt ?? null,
        issuerExpired: body.cardStatus === 'expired',
        holderId: body.holderId ?? null,
        institutionId: body.institutionId ?? null,
        franchiseId: body.franchiseId ?? null,
        province: body.province ?? null,
        district: body.district ?? null,
        institutionLogoUrl: iSShool ? (body.institutionLogoUrl ?? null) : null,
        sectionName: iSShool ? (body.sectionName ?? null) : null,
        rollNumber: iSShool ? (body.rollNumber ?? null) : null,
        productVariant: body.productVariant ?? null,
        coverageAmount: body.coverageAmount ?? null,
        fatherName: body.fatherName ?? null,
        bFormNumber: iSShool ? (body.bFormNumber ?? null) : null,
        cnicNumber: iSShool ? null : (body.cnicNumber ?? null),
        address: body.address ?? null,
        city: body.city ?? null,
        guardianName: iSShool ? (body.guardianName ?? null) : null,
        guardianRelationship: iSShool ? (body.guardianRelationship ?? null) : null,
        guardianMobile: iSShool ? (body.guardianMobile ?? null) : null,
        nomineeName: iSShool ? null : (body.nomineeName ?? null),
        nomineeRelationship: iSShool ? null : (body.nomineeRelationship ?? null),
        nomineeMobile: iSShool ? null : (body.nomineeMobile ?? null),
        institutionAddress: iSShool ? (body.institutionAddress ?? null) : null,
        institutionCity: iSShool ? (body.institutionCity ?? null) : null,
        institutionContact: iSShool ? (body.institutionContact ?? null) : null,
        // Employee (corporate) cards only; the issuer sends null for others.
        companyName: body.companyName ?? null,
        designation: body.designation ?? null,
        department: body.department ?? null,
        branchLocation: body.branchLocation ?? null,
      },
    };
  }

  async fetchAccountByEmail(email: string): Promise<ExternalAccount | null> {
    // Email in the body, never the URL/query (keeps it out of logs/history).
    const response = await this.send(`${this.baseUrl}/integrations/ecommerce/accounts/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': this.apiKey },
      body: JSON.stringify({ email }),
    });

    // 404 = no importable account for this email. Also treat a deployment that
    // doesn't have the route yet (older issuer) as "no account", not an outage,
    // so sign-in on this store keeps working against an un-upgraded issuer.
    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      this.logger.warn(`account lookup failed: HTTP ${response.status}`);
      throw new ServiceUnavailableException(
        'The account service is temporarily unavailable. Please try again shortly.',
      );
    }

    const body = (await response.json()) as ExternalAccountResponse;
    return {
      email: body.email,
      fullName: body.fullName,
      holderType: toExternalHolderType(body.holderType),
      contactNumber: body.contactNumber ?? null,
      bloodGroup: body.bloodGroup ?? null,
      activeCardNumber: body.activeCardNumber ?? null,
    };
  }

  /** Reads the JSON error body of a non-2xx response; null when it is not JSON. */
  private async readErrorBody(
    response: Response,
  ): Promise<{ message?: string; errorCode?: string } | null> {
    try {
      return (await response.json()) as { message?: string; errorCode?: string };
    } catch {
      return null;
    }
  }

  private integrationUrl(cardNumber: string, action: string): string {
    return `${this.baseUrl}/integrations/ecommerce/cards/${encodeURIComponent(cardNumber)}/${action}`;
  }

  /** Network failures/timeouts become a 503 rather than a raw fetch error. */
  private async send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      this.logger.error(`external card system unreachable (${url}): ${String(error)}`);
      throw new ServiceUnavailableException(
        'The card verification service is temporarily unavailable. Please try again shortly.',
      );
    }
  }

  /**
   * A 404 from Nest's router ("Cannot POST ...") means the integration
   * route doesn't exist on that deployment yet  distinct from a 404
   * "Card not found" returned by the route itself.
   */
  private async isMissingRoute(response: Response): Promise<boolean> {
    if (response.status !== 404) {
      return false;
    }
    const message = await this.extractErrorMessage(response.clone());
    return message === null || /^Cannot (GET|POST)/i.test(message);
  }

  private async extractErrorMessage(response: Response): Promise<string | null> {
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        return body.message.join(', ');
      }
      return body.message ?? null;
    } catch {
      return null;
    }
  }
}
