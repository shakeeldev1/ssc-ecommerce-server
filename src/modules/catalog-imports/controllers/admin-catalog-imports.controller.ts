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
  Query,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { CatalogImportsService } from '@/modules/catalog-imports/services/catalog-imports.service';
import {
  CatalogImageBatchService,
  MAX_IMAGE_BATCH_FILES,
  MAX_IMAGE_BYTES,
} from '@/modules/catalog-imports/services/catalog-image-batch.service';
import { MAX_IMPORT_BYTES } from '@/modules/catalog-imports/utils/import-validation';
import { RawResponse } from '@/common/decorators/raw-response.decorator';
import { assertCsvUpload } from '@/modules/catalog-imports/controllers/vendor-catalog-imports.controller';

/**
 * Admin product imports and image batches, for a vendor chosen with vendorId. Products are
 * created and owned by that vendor, and every row is reviewed like a vendor upload.
 */
@Controller('admin/catalog')
@Roles(UserRole.SUPER_ADMIN)
@RequirePermission(Permission.PRODUCTS)
export class AdminCatalogImportsController {
  constructor(
    private readonly imports: CatalogImportsService,
    private readonly images: CatalogImageBatchService,
  ) {}

  @Get('imports/template.csv')
  @RawResponse()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="products-template-admin.csv"')
  template(): string {
    return this.imports.template(true);
  }

  @Post('imports')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Query('vendorId', new ParseUUIDPipe()) vendorId: string,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<{ jobId: string; status: 'validating' }> {
    return this.imports.uploadForVendor(user, vendorId, assertCsvUpload(file));
  }

  @Get('imports/:jobId')
  status(@CurrentUser() user: AuthenticatedUser, @Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.imports.status(jobId, user, true);
  }

  @Post('imports/:jobId/commit')
  @HttpCode(HttpStatus.ACCEPTED)
  commit(@CurrentUser() user: AuthenticatedUser, @Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.imports.commit(jobId, user, true);
  }

  @Post('images')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FilesInterceptor('files', MAX_IMAGE_BATCH_FILES, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES },
    }),
  )
  attachImages(
    @Query('vendorId', new ParseUUIDPipe()) vendorId: string,
    @UploadedFiles() files: Express.Multer.File[] = [],
  ) {
    if (files.length === 0) throw new BadRequestException('Upload at least one image in the "files" field');
    return this.images.attachForVendor(vendorId, files);
  }
}
