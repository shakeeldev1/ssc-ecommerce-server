/** Same patterns the student and corporate registrations use (studentSmartCard corporate DTOs). */

/** Public contact number: landline or mobile, with optional +92 / 0 prefix. */
export const PK_CONTACT_PHONE_PATTERN = /^(?:\+?92|0)\d{9,10}$/;

/** Mobile number: a 3xx mobile with optional +92 / 0 prefix. */
export const PK_MOBILE_PATTERN = /^(?:\+?92|0)?3\d{9}$/;

/** 13-digit CNIC, without dashes. */
export const CNIC_PATTERN = /^\d{13}$/;
