/** Which kind of record this student was synced from in the external Student Smart Card system. */
export enum ExternalHolderType {
  STUDENT = 'student',
  INDIVIDUAL = 'individual',
  /** Corporate (employee) card issued through a company. Added 2026-11-18. */
  EMPLOYEE = 'employee',
}
