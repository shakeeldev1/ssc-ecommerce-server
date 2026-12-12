import { toStorefrontProduct } from '@/modules/catalog/utils/storefront-product.util';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { Permission } from '@/modules/team/enums/permission.enum';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
  ParseUUIDPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { AddImageUrlDto } from '@/modules/catalog/dto/add-image-url.dto';
import { CreateProductVariantDto } from '@/modules/catalog/dto/create-product-variant.dto';
import { UpdateProductPricingDto } from '@/modules/catalog/dto/update-product-pricing.dto';
import { CreateProductDto, SubmitProductDto } from '@/modules/catalog/dto/create-product.dto';
import {
  ListMyProductsQueryDto,
  ListProductsQueryDto,
  DuplicateVariantReport,
  ProductAdminCounts,
} from '@/modules/catalog/dto/list-products-query.dto';
import { UpdateProductApprovalDto } from '@/modules/catalog/dto/update-product-approval.dto';
import { SetVariantStockDto } from '@/modules/catalog/dto/set-variant-stock.dto';
import { UpdateProductVariantDto } from '@/modules/catalog/dto/update-product-variant.dto';
import { UpdateProductDto } from '@/modules/catalog/dto/update-product.dto';
import { ProductApprovalHistory } from '@/modules/catalog/entities/product-approval-history.entity';
import { ProductImage } from '@/modules/catalog/entities/product-image.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductsService } from '@/modules/catalog/products.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const CATALOG_MANAGERS = [UserRole.SUPER_ADMIN, UserRole.VENDOR, UserRole.WHOLESALE_VENDOR];

@ApiTags('catalog-products')
@Controller('catalog/products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Browse products (paginated, filterable)' })
  async list(@Query() query: ListProductsQueryDto): Promise<PaginatedResult<Product>> {
    const page = await this.productsService.list(query);
    return { ...page, items: page.items.map(toStorefrontProduct) };
  }

  @Get('mine')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: "List the current vendor's own products (including inactive ones)" })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyProductsQueryDto,
  ): Promise<PaginatedResult<Product>> {
    return this.productsService.listMine(user, query);
  }

  @Get('admin/all')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.PRODUCTS)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin: list every product including inactive/draft listings' })
  listAll(
    @Query() query: ListProductsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaginatedResult<Product>> {
    return this.productsService.listAll(query, user);
  }

  // Declared before admin/:id so the literal path is not read as an id.
  @Get('admin/counts')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.PRODUCTS)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin: product counts by approval and active state (SQL)' })
  adminCounts(): Promise<ProductAdminCounts> {
    return this.productsService.adminCounts();
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post(':id/variants/:variantId/image')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Set or replace the optional photo of one variant' })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    }),
  )
  async setVariantImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProductVariant> {
    if (!file) {
      throw new BadRequestException('An "image" file is required');
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException('Image must be a JPEG, PNG or WEBP file');
    }
    return this.productsService.setVariantImage(productId, variantId, file.buffer, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Delete(':id/variants/:variantId/image')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove the photo of one variant (it falls back to the product gallery)' })
  removeVariantImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
  ): Promise<void> {
    return this.productsService.removeVariantImage(productId, variantId, user);
  }

  // Read-only. Declared before admin/:id so the literal path is not read as an id.
  @Get('admin/duplicate-variants')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.PRODUCTS)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin: variants of one product that share an attribute combination (read-only)',
  })
  duplicateVariants(): Promise<DuplicateVariantReport> {
    return this.productsService.duplicateVariantReport();
  }

  @Get('admin/:id')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.PRODUCTS)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin: one product in any approval state, with its vendor' })
  findOneForAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Product> {
    return this.productsService.findForAdmin(id, user);
  }

  @Public()
  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Get(':id/manage')
  @ApiOperation({
    summary: 'Owner or store manager: a product in any state (including drafts), with bulk prices',
  })
  findManaged(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Product & { priceTiers: { minQuantity: number; pricePerUnit: number }[] }> {
    return this.productsService.findManaged(id, user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a product with its variants and images' })
  async findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Product> {
    return toStorefrontProduct(await this.productsService.findPublicOrFail(id));
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post()
  @ApiOperation({
    summary: 'Create a product (admin: platform product; vendor: their own listing)',
  })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateProductDto): Promise<Product> {
    return this.productsService.create(dto, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Patch(':id')
  @ApiOperation({ summary: 'Update a product' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<Product> {
    return this.productsService.update(id, dto, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Put(':id/pricing')
  @ApiOperation({
    summary: 'Set the product price, crossed-out price and quantity tiers together',
    description:
      'Options without their own price follow the new price. Tiers apply to the total quantity of the product in the cart.',
  })
  updatePricing(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateProductPricingDto,
  ): Promise<{
    price: number;
    compareAtPrice: number | null;
    tiers: { minQuantity: number; pricePerUnit: number }[];
  }> {
    return this.productsService.updateProductPricing(productId, dto, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post(':id/variants')
  @ApiOperation({ summary: 'Add a variant (SKU) to a product' })
  createVariant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body() dto: CreateProductVariantDto,
  ): Promise<ProductVariant> {
    return this.productsService.createVariant(productId, dto, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Patch(':id/variants/:variantId')
  @ApiOperation({ summary: 'Update a variant' })
  updateVariant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateProductVariantDto,
  ): Promise<ProductVariant> {
    return this.productsService.updateVariant(productId, variantId, dto, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Put(':id/variants/:variantId/stock')
  @ApiOperation({ summary: 'Set the on-hand stock of a variant to a counted quantity' })
  setVariantStock(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: SetVariantStockDto,
  ): Promise<Inventory> {
    return this.productsService.setVariantStock(
      productId,
      variantId,
      dto.branchId,
      dto.quantity,
      user,
      dto.reason,
    );
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post(':id/images')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Add a gallery image to a product' })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    }),
  )
  async addImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProductImage> {
    if (!file) {
      throw new BadRequestException('An "image" file is required');
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException('Image must be a JPEG, PNG or WEBP file');
    }
    return this.productsService.addImage(productId, file.buffer, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post(':id/images/url')
  @ApiOperation({ summary: 'Add a gallery image to a product by pasting an image link' })
  addImageFromUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body() dto: AddImageUrlDto,
  ): Promise<ProductImage> {
    return this.productsService.addImageFromUrl(productId, dto.url, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post(':id/variants/:variantId/image/url')
  @ApiOperation({ summary: 'Set the optional photo of one variant by pasting an image link' })
  setVariantImageFromUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: AddImageUrlDto,
  ): Promise<ProductVariant> {
    return this.productsService.setVariantImageFromUrl(productId, variantId, dto.url, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Delete(':id/images/:imageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a product image' })
  async removeImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ): Promise<void> {
    await this.productsService.removeImage(productId, imageId, user);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.PRODUCTS)
  @Patch(':id/approval')
  @ApiOperation({
    summary: 'Admin: approve, reject, or request changes on a pending product',
  })
  setApproval(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductApprovalDto,
  ): Promise<Product> {
    return this.productsService.setApproval(id, dto.status, user, dto.reason);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post(':id/submit')
  @ApiOperation({
    summary:
      'Submit a draft for review (a store manager’s product goes live). Also resubmits a rejected or changes-requested product.',
  })
  submitForReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitProductDto,
  ): Promise<Product> {
    return this.productsService.submitForReview(id, user, dto);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Approval history of a product (owner or admin)' })
  approvalHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProductApprovalHistory[]> {
    return this.productsService.approvalHistory(id, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a product (admin: any; vendor: their own)' })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.productsService.remove(id, user);
  }
}
