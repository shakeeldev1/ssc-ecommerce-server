import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProductsService } from '@/modules/catalog/products.service';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { VendorsService } from '@/modules/vendors/vendors.service';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { parseImageFilename } from '@/modules/catalog-imports/utils/image-filename';

export const MAX_IMAGE_BATCH_FILES = 2000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface BatchImage {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
}

export interface ImageBatchResult {
  matched: Array<{ sku: string; count: number }>;
  unmatched: Array<{ file: string; reason: string }>;
}

@Injectable()
export class CatalogImageBatchService {
  constructor(
    private readonly products: ProductsService,
    private readonly vendors: VendorsService,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    @InjectRepository(Vendor)
    private readonly vendorsRepository: Repository<Vendor>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  /** Vendor attaches images to its own products. */
  async attachAsVendor(actor: AuthenticatedUser, files: BatchImage[]): Promise<ImageBatchResult> {
    const vendorId = await this.vendors.getApprovedVendorIdForUser(actor.id);
    return this.attach(vendorId, actor, files);
  }

  /** Admin attaches images for a chosen vendor, acting with that vendor's account so ownership rules apply. */
  async attachForVendor(vendorId: string, files: BatchImage[]): Promise<ImageBatchResult> {
    const vendor = await this.vendorsRepository.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('Vendor not found');
    const user = await this.usersRepository.findOne({ where: { id: vendor.userId } });
    if (!user) throw new NotFoundException('Vendor account not found');
    const actor: AuthenticatedUser = {
      id: user.id,
      email: user.email,
      role: UserRole.VENDOR,
      permissions: [],
    };
    return this.attach(vendorId, actor, files);
  }

  private async attach(vendorId: string, actor: AuthenticatedUser, files: BatchImage[]): Promise<ImageBatchResult> {
    const unmatched: ImageBatchResult['unmatched'] = [];
    const bySku = new Map<string, Array<{ index: number; file: BatchImage }>>();

    for (const file of files) {
      const parsed = parseImageFilename(file.originalname);
      if (!parsed.ok) {
        unmatched.push({ file: file.originalname, reason: parsed.reason });
        continue;
      }
      if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
        unmatched.push({ file: file.originalname, reason: 'File is not a JPEG, PNG or WEBP image' });
        continue;
      }
      if (file.buffer.length > MAX_IMAGE_BYTES) {
        unmatched.push({ file: file.originalname, reason: 'Image is larger than 5 MB' });
        continue;
      }
      const list = bySku.get(parsed.sku) ?? [];
      list.push({ index: parsed.index, file });
      bySku.set(parsed.sku, list);
    }

    const matched: ImageBatchResult['matched'] = [];
    for (const [sku, entries] of bySku) {
      const variant = await this.variantsRepository.findOne({ where: { sku }, relations: { product: true } });
      if (!variant) {
        for (const entry of entries) unmatched.push({ file: entry.file.originalname, reason: `SKU "${sku}" was not found` });
        continue;
      }
      if (variant.product.vendorId !== vendorId) {
        for (const entry of entries) {
          unmatched.push({ file: entry.file.originalname, reason: `SKU "${sku}" belongs to another vendor` });
        }
        continue;
      }

      const ordered = [...entries].sort((a, b) => a.index - b.index);
      const seen = new Set<number>();
      let count = 0;
      for (const entry of ordered) {
        if (seen.has(entry.index)) {
          unmatched.push({ file: entry.file.originalname, reason: `Image number ${entry.index} is repeated for SKU "${sku}"` });
          continue;
        }
        seen.add(entry.index);
        try {
          await this.products.addImage(variant.productId, entry.file.buffer, actor);
          count += 1;
        } catch (error) {
          unmatched.push({
            file: entry.file.originalname,
            reason: error instanceof Error ? error.message : 'Image could not be saved',
          });
        }
      }
      if (count > 0) matched.push({ sku, count });
    }

    return { matched, unmatched };
  }
}
