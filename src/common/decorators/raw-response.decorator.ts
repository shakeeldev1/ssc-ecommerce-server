import { SetMetadata } from '@nestjs/common';

export const RAW_RESPONSE_KEY = 'rawResponse';

/**
 * Marks a route whose body is sent as it is (for example a CSV file). The global response wrapper
 * leaves these bodies alone instead of wrapping them in the usual JSON envelope.
 */
export const RawResponse = () => SetMetadata(RAW_RESPONSE_KEY, true);
