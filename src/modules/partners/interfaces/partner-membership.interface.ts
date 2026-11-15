import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';

/** The partner a signed-in user acts for, and the user's role on that partner's team. */
export interface PartnerMembership {
  partner: Partner;
  member: PartnerMember;
}
