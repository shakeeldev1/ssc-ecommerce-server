export enum PartnerMemberRole {
  /** The owner and anyone the owner promotes. Manages terms, profile and the team. */
  ADMIN = 'admin',
  /** Records sales and views history. Cannot change terms or manage the team. */
  MANAGER = 'manager',
}
