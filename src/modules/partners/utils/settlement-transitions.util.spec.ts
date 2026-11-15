import { PartnerSettlementStatus as S } from '@/modules/partners/enums/partner-settlement-status.enum';
import {
  canCancelSettlement,
  canSubmitSettlementProof,
  canTransitionSettlement,
} from '@/modules/partners/utils/settlement-transitions.util';

describe('canTransitionSettlement', () => {
  it('allows requested -> proof_submitted (partner uploads proof)', () => {
    expect(canTransitionSettlement(S.REQUESTED, S.PROOF_SUBMITTED)).toBe(true);
  });

  it('allows proof_submitted -> received (admin confirms)', () => {
    expect(canTransitionSettlement(S.PROOF_SUBMITTED, S.RECEIVED)).toBe(true);
  });

  it('allows requested -> cancelled (admin cancels before proof)', () => {
    expect(canTransitionSettlement(S.REQUESTED, S.CANCELLED)).toBe(true);
  });

  it('does not allow a skip from requested straight to received', () => {
    expect(canTransitionSettlement(S.REQUESTED, S.RECEIVED)).toBe(false);
  });

  it('does not allow cancelling after proof was submitted', () => {
    expect(canTransitionSettlement(S.PROOF_SUBMITTED, S.CANCELLED)).toBe(false);
  });

  it('treats received as terminal', () => {
    for (const to of Object.values(S)) {
      expect(canTransitionSettlement(S.RECEIVED, to)).toBe(false);
    }
  });

  it('treats cancelled as terminal', () => {
    for (const to of Object.values(S)) {
      expect(canTransitionSettlement(S.CANCELLED, to)).toBe(false);
    }
  });

  it('does not allow moving back to requested from any state', () => {
    for (const from of Object.values(S)) {
      expect(canTransitionSettlement(from, S.REQUESTED)).toBe(false);
    }
  });

  it('does not allow a status to transition to itself', () => {
    for (const status of Object.values(S)) {
      expect(canTransitionSettlement(status, status)).toBe(false);
    }
  });
});

describe('canCancelSettlement', () => {
  it('allows cancelling a requested settlement with no proof', () => {
    expect(canCancelSettlement({ status: S.REQUESTED, paymentProofPublicId: null })).toBe(true);
  });

  it('refuses to cancel once a proof has been attached', () => {
    expect(canCancelSettlement({ status: S.REQUESTED, paymentProofPublicId: 'proof/abc' })).toBe(
      false,
    );
  });

  it('refuses to cancel a settlement that is no longer requested', () => {
    expect(canCancelSettlement({ status: S.PROOF_SUBMITTED, paymentProofPublicId: null })).toBe(
      false,
    );
    expect(canCancelSettlement({ status: S.RECEIVED, paymentProofPublicId: null })).toBe(false);
    expect(canCancelSettlement({ status: S.CANCELLED, paymentProofPublicId: null })).toBe(false);
  });
});

describe('canSubmitSettlementProof', () => {
  it('accepts proof only while the settlement is requested', () => {
    expect(canSubmitSettlementProof(S.REQUESTED)).toBe(true);
    expect(canSubmitSettlementProof(S.PROOF_SUBMITTED)).toBe(false);
    expect(canSubmitSettlementProof(S.RECEIVED)).toBe(false);
    expect(canSubmitSettlementProof(S.CANCELLED)).toBe(false);
  });
});
