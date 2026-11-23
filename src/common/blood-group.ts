import { IsIn } from 'class-validator';

/** Blood groups a person can choose. 'not_confirmed' is a valid answer when the person does not know. */
export const BLOOD_GROUPS = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
  'not_confirmed',
] as const;

export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const DEFAULT_BLOOD_GROUP: BloodGroup = 'not_confirmed';

/** Required on person forms: the value must be one of BLOOD_GROUPS. */
export const IsBloodGroup = () =>
  IsIn(BLOOD_GROUPS, { message: 'bloodGroup must be one of the listed blood groups' });
