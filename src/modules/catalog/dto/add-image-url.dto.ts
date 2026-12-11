import { IsString, MaxLength } from 'class-validator';
import { MAX_EXTERNAL_IMAGE_URL_LENGTH } from '@/common/utils/external-image-url.util';

/** Body for adding a product or variant image by link. The server validates the link; it is never fetched. */
export class AddImageUrlDto {
  @IsString()
  @MaxLength(MAX_EXTERNAL_IMAGE_URL_LENGTH)
  url: string;
}
