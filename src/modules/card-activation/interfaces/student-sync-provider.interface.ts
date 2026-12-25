import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';

export const STUDENT_SYNC_PROVIDER = Symbol('STUDENT_SYNC_PROVIDER');

export interface ExternalCardProfile {
  cardNumber: string;
  /** The holder's stable ID in the card system. Survives reissues. Optional for older issuers. */
  holderId?: string | null;
  /** The holder's school (institution) in the card system. Null for individuals and older issuers. */
  institutionId?: string | null;
  /** The holder's franchise (district) in the card system. Null when not linked. */
  franchiseId?: string | null;
  /** Administrative area of the holder, used for targeting offers. */
  province?: string | null;
  district?: string | null;
  holderType: ExternalHolderType;
  fullName: string;
  email: string | null;
  contactNumber: string | null;
  dateOfBirth: string | null;
  gender: 'male' | 'female' | 'other' | null;
  photoUrl: string | null;
  institutionName: string | null;
  className: string | null;
  // Fields below were added to the external contract later; an older
  // deployment of that system omits them, so they are always nullable.
  /** Issued/expiry dates as recorded by the card issuer. */
  issuedAt: string | null;
  expiresAt: string | null;
  /** True when the issuer reports the card as expired (its profile is still returned). */
  issuerExpired?: boolean;
  /** School-linked students only (always null for individuals). */
  institutionLogoUrl: string | null;
  sectionName: string | null;
  rollNumber: string | null;
  /** EFU takaful product variant (1-10) and derived coverage (PKR). */
  productVariant: number | null;
  coverageAmount: number | null;
  // Extended cardholder details, so SS can render the full physical card face
  // identically to the issuer. All optional; school-only fields are null for
  // individuals and vice-versa.
  fatherName: string | null;
  /** Student B-Form number (school-linked students only). */
  bFormNumber: string | null;
  /** CNIC number (individual holders only). */
  cnicNumber: string | null;
  /** Address line  guardian's for students, own for individuals. */
  address: string | null;
  /** City  guardian's for students, own for individuals. */
  city: string | null;
  // Emergency contact: guardian (students) / nominee (individuals).
  guardianName: string | null;
  guardianRelationship: string | null;
  guardianMobile: string | null;
  nomineeName: string | null;
  nomineeRelationship: string | null;
  nomineeMobile: string | null;
  // Issuing institution contact (students only) for the card's return footer.
  institutionAddress: string | null;
  institutionCity: string | null;
  institutionContact: string | null;
  // Employee (corporate) cards only; null for students and individuals.
  companyName: string | null;
  designation: string | null;
  department: string | null;
  branchLocation: string | null;
}

/**
 * Talks to the external Student Smart Card system
 * (see EXTERNAL_INTEGRATION_SPEC.md) to verify a physical card and pull the
 * holder's profile. Cards are issued and owned by that system  SS never
 * generates its own card numbers.
 */
/**
 * What the card system said about a profile request. `unavailable` carries its
 * `errorCode` (for example CARD_NOT_ACTIVATED or CARD_SUSPENDED) so SS can explain why.
 */
export type CardProfileOutcome =
  | { kind: 'profile'; profile: ExternalCardProfile }
  | { kind: 'not_found' }
  | { kind: 'unavailable'; code: string; message: string };

/**
 * A holder *account* on the issuer, looked up by email so SSC can import it into
 * the store. Minimal identity only (no password) plus the holder's active card
 * number, if any, so SSC can also pull the full card profile and link the card.
 */
export interface ExternalAccount {
  email: string;
  fullName: string;
  holderType: ExternalHolderType;
  contactNumber: string | null;
  /** A standard blood-group value ('A+', …, 'not_confirmed') or null. */
  bloodGroup: string | null;
  activeCardNumber: string | null;
}

export interface StudentSyncProvider {
  requestOtp(cardNumber: string): Promise<void>;
  /**
   * Resolves false only for a wrong/expired code; throws
   * ServiceUnavailableException when the external system can't be reached,
   * so an outage is never reported to the holder as "invalid code".
   */
  verifyOtp(cardNumber: string, code: string): Promise<boolean>;
  fetchProfile(cardNumber: string): Promise<ExternalCardProfile | null>;
  fetchProfileOutcome(cardNumber: string): Promise<CardProfileOutcome>;
  /** Looks up a holder account by email; null when there's no importable account. */
  fetchAccountByEmail(email: string): Promise<ExternalAccount | null>;
}
