// The pg driver is used only by a database-backed test and ships without type declarations
// in this project. Declare it loosely so the test type-checks. Remove if @types/pg is added.
declare module 'pg';
