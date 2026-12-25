import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import {
  CardProfileOutcome,
  ExternalAccount,
  ExternalCardProfile,
  StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';

const OTP_TTL_MS = 5 * 60 * 1000;

interface PendingOtp {
  code: string;
  expiresAt: number;
}

/**
 * Stand-in for the real studentsmartcardpk.com integration (not built yet
 * see EXTERNAL_INTEGRATION_SPEC.md). Accepts ANY card number and returns a
 * deterministic fake profile, so the activation flow can be built and
 * tested end-to-end now. Swap for an HTTP-backed implementation, in
 * card-activation.module.ts, once the real endpoint exists.
 */
@Injectable()
export class MockStudentSyncProvider implements StudentSyncProvider {
  private readonly logger = new Logger(MockStudentSyncProvider.name);
  private readonly pendingOtps = new Map<string, PendingOtp>();

  requestOtp(cardNumber: string): Promise<void> {
    const code = randomInt(100_000, 1_000_000).toString();
    this.pendingOtps.set(cardNumber, { code, expiresAt: Date.now() + OTP_TTL_MS });
    this.logger.log(`OTP for ${cardNumber} (card_verification): ${code}`);
    return Promise.resolve();
  }

  verifyOtp(cardNumber: string, code: string): Promise<boolean> {
    const pending = this.pendingOtps.get(cardNumber);
    if (!pending || pending.expiresAt < Date.now() || pending.code !== code) {
      return Promise.resolve(false);
    }
    this.pendingOtps.delete(cardNumber);
    return Promise.resolve(true);
  }

  /**
   * Card numbers starting with "IND-" (the external system issues individual
   * cards as IND-CARD-XXXXXXXX) mock an individual holder; anything else
   * mocks a school-linked student.
   */
  async fetchProfileOutcome(cardNumber: string): Promise<CardProfileOutcome> {
    const profile = await this.fetchProfile(cardNumber);
    return profile ? { kind: 'profile', profile } : { kind: 'not_found' };
  }

  /**
   * Stand-in account lookup for local dev. Returns a holder account for any
   * email EXCEPT one ending in "@newuser.test" (→ null, to exercise the
   * "no .com account" path). An email starting "carded-" also gets an active
   * card number so the account+card import path can be tested.
   */
  fetchAccountByEmail(email: string): Promise<ExternalAccount | null> {
    const normalized = email.trim().toLowerCase();
    if (normalized.endsWith('@newuser.test')) {
      return Promise.resolve(null);
    }
    const hasCard = normalized.startsWith('carded-');
    return Promise.resolve({
      email: normalized,
      fullName: `Imported ${normalized}`,
      holderType: ExternalHolderType.INDIVIDUAL,
      contactNumber: '+923000000002',
      bloodGroup: 'O+',
      activeCardNumber: hasCard ? 'IND-CARD-IMPORTED1' : null,
    });
  }

  fetchProfile(cardNumber: string): Promise<ExternalCardProfile | null> {
    const email = `${cardNumber.toLowerCase().replace(/[^a-z0-9]/g, '')}@example.com`;
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

    const upper = cardNumber.toUpperCase();

    if (upper.startsWith('COR-') || upper.startsWith('EMP-')) {
      return Promise.resolve({
        cardNumber,
        institutionId: null,
        franchiseId: null,
        holderType: ExternalHolderType.EMPLOYEE,
        fullName: `Test Employee ${cardNumber}`,
        email,
        contactNumber: '+923000000003',
        dateOfBirth: '1990-05-15',
        gender: 'male',
        photoUrl: null,
        institutionName: null,
        className: null,
        issuedAt,
        expiresAt,
        institutionLogoUrl: null,
        sectionName: null,
        rollNumber: null,
        productVariant: 10,
        coverageAmount: 1_000_000,
        fatherName: 'Javed Akhtar',
        bFormNumber: null,
        cnicNumber: '35202-7654321-1',
        address: null,
        city: null,
        guardianName: null,
        guardianRelationship: null,
        guardianMobile: null,
        nomineeName: 'Javed Akhtar',
        nomineeRelationship: 'father',
        nomineeMobile: '+923001234567',
        institutionAddress: null,
        institutionCity: null,
        institutionContact: null,
        companyName: 'Acme Technologies',
        designation: 'IT Manager',
        department: 'IT',
        branchLocation: 'Vehari',
      });
    }

    if (upper.startsWith('IND-')) {
      return Promise.resolve({
        cardNumber,
        institutionId: null,
        franchiseId: null,
        holderType: ExternalHolderType.INDIVIDUAL,
        fullName: `Test Individual ${cardNumber}`,
        email,
        contactNumber: '+923000000001',
        dateOfBirth: '1995-01-01',
        gender: 'female',
        photoUrl: null,
        institutionName: null,
        className: null,
        issuedAt,
        expiresAt,
        institutionLogoUrl: null,
        sectionName: null,
        rollNumber: null,
        productVariant: 3,
        coverageAmount: 300_000,
        fatherName: 'Abdul Rahman',
        bFormNumber: null,
        cnicNumber: '35202-1234567-1',
        address: 'House 12, Street 4, Gulberg',
        city: 'Lahore',
        guardianName: null,
        guardianRelationship: null,
        guardianMobile: null,
        nomineeName: 'Ayesha Khan',
        nomineeRelationship: 'spouse',
        nomineeMobile: '+923001234567',
        institutionAddress: null,
        institutionCity: null,
        institutionContact: null,
        companyName: null,
        designation: null,
        department: null,
        branchLocation: null,
      });
    }

    return Promise.resolve({
      cardNumber,
      institutionId: null,
      franchiseId: null,
      holderType: ExternalHolderType.STUDENT,
      fullName: `Test Student ${cardNumber}`,
      email,
      contactNumber: '+923000000000',
      dateOfBirth: '2007-01-01',
      gender: 'male',
      photoUrl: null,
      institutionName: 'Demo High School',
      className: '10th Grade',
      issuedAt,
      expiresAt,
      institutionLogoUrl: null,
      sectionName: 'A',
      rollNumber: '1042',
      productVariant: 5,
      coverageAmount: 500_000,
      fatherName: 'Muhammad Aslam',
      bFormNumber: '35202-7654321-9',
      cnicNumber: null,
      address: 'House 45, Block C, Model Town',
      city: 'Lahore',
      guardianName: 'Muhammad Aslam',
      guardianRelationship: 'father',
      guardianMobile: '+923009876543',
      nomineeName: null,
      nomineeRelationship: null,
      nomineeMobile: null,
      institutionAddress: 'Main Boulevard, Gulberg III',
      institutionCity: 'Lahore',
      institutionContact: '+924235710000',
      companyName: null,
      designation: null,
      department: null,
      branchLocation: null,
    });
  }
}
