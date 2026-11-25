import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { CatalogImportsService } from '@/modules/catalog-imports/services/catalog-imports.service';
import {
  CatalogImageBatchService,
  MAX_IMAGE_BATCH_FILES,
  MAX_IMAGE_BYTES,
} from '@/modules/catalog-imports/services/catalog-image-batch.service';
import { MAX_IMPORT_BYTES } from '@/modules/catalog-imports/utils/import-validation';
import { RawResponse } from '@/common/decorators/raw-response.decorator';

/** Accepts a CSV by extension or by a CSV-like MIME type (browsers vary). */
export function assertCsvUpload(file: Express.Multer.File | undefined): Buffer {
  if (!file) throw new BadRequestException('A CSV file is required in the "file" field');
  const looksLikeCsv =
    file.originalname.toLowerCase().endsWith('.csv') ||
    ['text/csv', 'application/vnd.ms-excel', 'text/plain'].includes(file.mimetype);
  if (!looksLikeCsv) throw new BadRequestException('Upload a .csv file');
  return file.buffer;
}

/** Vendor product imports and image batches. Every write runs as the vendor's own account. */
@Controller('vendor/catalog')
@Roles(UserRole.VENDOR)
export class VendorCatalogImportsController {
  constructor(
    private readonly imports: CatalogImportsService,
    private readonly images: CatalogImageBatchService,
  ) {}

  @Get('imports/template.csv')
  @RawResponse()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="products-template.csv"')
  template(): string {
    return this.imports.template(false);
  }

  @Post('imports')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<{ jobId: string; status: 'validating' }> {
    return this.imports.uploadAsVendor(user, assertCsvUpload(file));
  }

  @Get('imports/:jobId')
  status(@CurrentUser() user: AuthenticatedUser, @Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.imports.status(jobId, user, false);
  }

  @Post('imports/:jobId/commit')
  @HttpCode(HttpStatus.ACCEPTED)
  commit(@CurrentUser() user: AuthenticatedUser, @Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.imports.commit(jobId, user, false);
  }

  @Post('images')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FilesInterceptor('files', MAX_IMAGE_BATCH_FILES, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES },
    }),
  )
  attachImages(@CurrentUser() user: AuthenticatedUser, @UploadedFiles() files: Express.Multer.File[] = []) {
    if (files.length === 0) throw new BadRequestException('Upload at least one image in the "files" field');
    return this.images.attachAsVendor(user, files);
  }
}
