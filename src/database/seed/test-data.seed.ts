/**
 * One-off test data for final testing on the TEST database.
 *
 * Run from the server folder:
 *   npx ts-node -r tsconfig-paths/register src/database/seed/test-data.seed.ts
 *
 * Creates: categories, brands, 4 approved products (variants, images, stock),
 * and one active account per dashboard. Aborts if the admin account already exists.
 */
import * as bcrypt from 'bcrypt';
import dataSource from '../data-source';
import { LEGAL_VERSION } from '../../common/legal/legal-consent';
import { User } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/users/enums/user-role.enum';
import { UserStatus } from '../../modules/users/enums/user-status.enum';
import { Category } from '../../modules/catalog/entities/category.entity';
import { Brand } from '../../modules/catalog/entities/brand.entity';
import { Product } from '../../modules/catalog/entities/product.entity';
import { ProductVariant } from '../../modules/catalog/entities/product-variant.entity';
import { ProductImage } from '../../modules/catalog/entities/product-image.entity';
import { ProductApprovalStatus } from '../../modules/catalog/enums/product-approval-status.enum';
import { Inventory } from '../../modules/inventory/entities/inventory.entity';
import { Vendor } from '../../modules/vendors/entities/vendor.entity';
import { VendorBranch } from '../../modules/vendors/entities/vendor-branch.entity';
import { VendorStatus } from '../../modules/vendors/enums/vendor-status.enum';
import {
  MAIN_BRANCH_NAME,
  VendorBranchStatus,
} from '../../modules/vendors/enums/vendor-branch-status.enum';
import { CourierCompany } from '../../modules/courier/entities/courier-company.entity';
import { Partner } from '../../modules/partners/entities/partner.entity';
import { PartnerBranch } from '../../modules/partners/entities/partner-branch.entity';
import { PartnerMember } from '../../modules/partners/entities/partner-member.entity';
import { PartnerStatus } from '../../modules/partners/enums/partner-status.enum';
import { PartnerType } from '../../modules/partners/enums/partner-type.enum';
import { PartnerMemberRole } from '../../modules/partners/enums/partner-member-role.enum';
import { PaymentFrequency } from '../../modules/partners/enums/payment-frequency.enum';
import { StudentProfile } from '../../modules/students/entities/student-profile.entity';
import { Gender } from '../../modules/students/enums/gender.enum';

const PASSWORD = 'Test@1234';
const ADMIN_EMAIL = 'admin@example.com';

const placeholder = (text: string) =>
  `https://placehold.co/800x800/png?text=${encodeURIComponent(text).replace(/%20/g, '+')}`;

async function main(): Promise<void> {
  await dataSource.initialize();
  try {
    await dataSource.transaction(async (m) => {
      const existingAdmin = await m.getRepository(User).findOne({ where: { email: ADMIN_EMAIL } });
      if (existingAdmin) {
        throw new Error(`Test data already present (${ADMIN_EMAIL} exists). Nothing changed.`);
      }

      const passwordHash = await bcrypt.hash(PASSWORD, 10);
      const now = new Date();
      const account = (
        email: string,
        fullName: string,
        role: UserRole,
        extra: Partial<User> = {},
      ): Partial<User> => ({
        email,
        fullName,
        role,
        passwordHash,
        status: UserStatus.ACTIVE,
        isEmailVerified: true,
        isPhoneVerified: false,
        isPasswordSet: true,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        legalVersion: LEGAL_VERSION,
        ...extra,
      });

      // ---- Categories -------------------------------------------------------
      const catRepo = m.getRepository(Category);
      const makeCat = async (name: string, slug: string, parent: Category | null = null) =>
        catRepo.save(catRepo.create({ name, slug, parentId: parent?.id ?? null, isActive: true }));
      const stationery = await makeCat('Stationery', 'stationery');
      const notebooks = await makeCat('Notebooks', 'notebooks', stationery);
      const pens = await makeCat('Pens', 'pens', stationery);
      const electronics = await makeCat('Electronics', 'electronics');
      const headphones = await makeCat('Headphones', 'headphones', electronics);
      const clothing = await makeCat('Clothing', 'clothing');
      const uniforms = await makeCat('School Uniforms', 'school-uniforms', clothing);

      // ---- Brands -----------------------------------------------------------
      const brandRepo = m.getRepository(Brand);
      const acme = await brandRepo.save(brandRepo.create({ name: 'Acme Stationers', isActive: true }));
      const globex = await brandRepo.save(brandRepo.create({ name: 'Globex Audio', isActive: true }));
      const initech = await brandRepo.save(brandRepo.create({ name: 'Initech Apparel', isActive: true }));

      // ---- Vendor (dashboard: vendor) ---------------------------------------
      const vendorUser = await m
        .getRepository(User)
        .save(m.getRepository(User).create(account('vendor@example.com', 'Test Vendor', UserRole.VENDOR)));
      const vendor = await m.getRepository(Vendor).save(
        m.getRepository(Vendor).create({
          userId: vendorUser.id,
          businessName: 'Acme Stationers',
          businessType: 'Retail',
          taxId: null,
          contactPhone: '03001234567',
          bankAccountName: 'Acme Stationers',
          bankAccountNumber: '0000000000',
          bankName: 'Test Bank',
          status: VendorStatus.APPROVED,
          approvedAt: now,
        }),
      );
      const branch = await m.getRepository(VendorBranch).save(
        m.getRepository(VendorBranch).create({
          vendorId: vendor.id,
          name: MAIN_BRANCH_NAME,
          addressLine1: '1 Test Street, Gulberg',
          city: 'Lahore',
          state: 'Punjab',
          postalCode: '54000',
          country: 'Pakistan',
          phone: '03001234567',
          email: 'vendor@example.com',
          operatingHours: '9am - 6pm',
          isPrimary: true,
          status: VendorBranchStatus.ACTIVE,
        }),
      );

      // ---- Products, variants, images, stock ---------------------------------
      type VariantSeed = {
        sku: string;
        attributes: Record<string, string>;
        price: number;
        compareAtPrice?: number;
        stock: number;
        wholesaleMoq?: number;
      };
      type ProductSeed = {
        name: string;
        slug: string;
        description: string;
        specifications: Record<string, string>;
        category: Category;
        brand: Brand;
        studentDiscount: boolean;
        image: string;
        variants: VariantSeed[];
      };

      const productSeeds: ProductSeed[] = [
        {
          name: 'A5 Ruled Notebook (Pack of 3)',
          slug: 'a5-ruled-notebook-pack-of-3',
          description:
            'Three A5 ruled notebooks with 80 pages each. Smooth 70 gsm paper suits pens and pencils, and the hardcover keeps pages flat for daily school use.',
          specifications: { Size: 'A5', Pages: '80 per notebook', Paper: '70 gsm', Ruling: 'Single ruled' },
          category: notebooks,
          brand: acme,
          studentDiscount: true,
          image: placeholder('A5 Notebook'),
          variants: [
            {
              sku: 'NB-A5-3PK',
              attributes: { Pack: '3 pieces' },
              price: 450,
              compareAtPrice: 550,
              stock: 200,
              wholesaleMoq: 10,
            },
          ],
        },
        {
          name: 'Gel Pen Set (10 Colours)',
          slug: 'gel-pen-set-10-colours',
          description:
            'Ten smooth-writing gel pens in assorted colours with 0.7 mm tips. Quick-drying ink and comfortable grips make them a good pick for notes and projects.',
          specifications: { Tip: '0.7 mm', Ink: 'Quick-dry gel', Count: '10 colours' },
          category: pens,
          brand: acme,
          studentDiscount: true,
          image: placeholder('Gel Pen Set'),
          variants: [{ sku: 'PEN-GEL-10', attributes: { Set: '10 colours' }, price: 350, stock: 150 }],
        },
        {
          name: 'Wireless Headphones',
          slug: 'wireless-headphones',
          description:
            'Over-ear Bluetooth headphones with up to 20 hours of playback, a foldable frame and a built-in microphone for calls.',
          specifications: { Connectivity: 'Bluetooth 5.3', Battery: 'Up to 20 hours', Microphone: 'Built-in' },
          category: headphones,
          brand: globex,
          studentDiscount: false,
          image: placeholder('Wireless Headphones'),
          variants: [
            {
              sku: 'HP-BLK-01',
              attributes: { Colour: 'Black' },
              price: 3499,
              compareAtPrice: 3999,
              stock: 25,
            },
            { sku: 'HP-WHT-01', attributes: { Colour: 'White' }, price: 3499, stock: 0 },
          ],
        },
        {
          name: 'School Uniform Shirt',
          slug: 'school-uniform-shirt',
          description:
            'White cotton blend school shirt with a classic collar and button front. Machine washable and easy to iron.',
          specifications: { Material: 'Cotton blend', Colour: 'White', Care: 'Machine wash' },
          category: uniforms,
          brand: initech,
          studentDiscount: true,
          image: placeholder('School Uniform Shirt'),
          variants: [
            { sku: 'SHIRT-S', attributes: { Size: 'S' }, price: 1200, stock: 40, wholesaleMoq: 20 },
            { sku: 'SHIRT-M', attributes: { Size: 'M' }, price: 1200, stock: 60, wholesaleMoq: 20 },
            { sku: 'SHIRT-L', attributes: { Size: 'L' }, price: 1200, stock: 30, wholesaleMoq: 20 },
          ],
        },
      ];

      const productRepo = m.getRepository(Product);
      const variantRepo = m.getRepository(ProductVariant);
      const imageRepo = m.getRepository(ProductImage);
      const inventoryRepo = m.getRepository(Inventory);

      for (const seed of productSeeds) {
        const product = await productRepo.save(
          productRepo.create({
            name: seed.name,
            slug: seed.slug,
            description: seed.description,
            specifications: seed.specifications,
            categoryId: seed.category.id,
            brandId: seed.brand.id,
            vendorId: vendor.id,
            isStudentDiscountEligible: seed.studentDiscount,
            isActive: true,
            approvalStatus: ProductApprovalStatus.APPROVED,
          }),
        );
        await imageRepo.save(
          imageRepo.create({
            productId: product.id,
            url: seed.image,
            publicId: `test-data/${seed.slug}`,
            sortOrder: 0,
            isPrimary: true,
          }),
        );
        for (const v of seed.variants) {
          const variant = await variantRepo.save(
            variantRepo.create({
              productId: product.id,
              sku: v.sku,
              attributes: v.attributes,
              price: v.price,
              compareAtPrice: v.compareAtPrice ?? null,
              isActive: true,
              isWholesaleEligible: v.wholesaleMoq !== undefined,
              wholesaleMoq: v.wholesaleMoq ?? null,
            }),
          );
          await inventoryRepo.save(
            inventoryRepo.create({
              productVariantId: variant.id,
              branchId: branch.id,
              availableQuantity: v.stock,
              reservedQuantity: 0,
              damagedQuantity: 0,
              totalSoldQuantity: 0,
              totalReturnedQuantity: 0,
              lowStockThreshold: 5,
            }),
          );
        }
      }

      // ---- Student (dashboard: customer) ------------------------------------
      const userRepo = m.getRepository(User);
      const student = await userRepo.save(
        userRepo.create(account('student@example.com', 'Test Student', UserRole.STUDENT)),
      );
      await m.getRepository(StudentProfile).save(
        m.getRepository(StudentProfile).create({
          userId: student.id,
          studentIdNumber: 'SSC-TEST-0001',
          dateOfBirth: '2008-05-14',
          gender: Gender.MALE,
        }),
      );

      // ---- Partner (dashboard: partner) -------------------------------------
      const partnerUser = await userRepo.save(
        userRepo.create(account('partner@example.com', 'Test Partner', UserRole.PARTNER)),
      );
      const partner = await m.getRepository(Partner).save(
        m.getRepository(Partner).create({
          businessName: 'Test Partner Mart',
          businessType: PartnerType.STORE,
          registrationNumber: null,
          description: 'Test partner shop used for final testing.',
          province: 'Punjab',
          region: 'Lahore',
          district: 'Lahore',
          tehsil: 'Lahore City',
          place: 'Gulberg',
          addressLine: '1 Partner Road, Gulberg, Lahore',
          publicPhone: '03007654321',
          publicEmail: 'partner@example.com',
          ownerFullName: 'Test Partner',
          ownerCnic: '3520212345671',
          ownerMobile: '03007654321',
          discountPercent: 10,
          maxDiscountAmount: null,
          commissionPercent: 5,
          paymentFrequency: PaymentFrequency.MONTHLY,
          status: PartnerStatus.APPROVED,
          approvedAt: now,
        }),
      );
      const partnerBranch = await m.getRepository(PartnerBranch).save(
        m.getRepository(PartnerBranch).create({
          partnerId: partner.id,
          name: 'Gulberg Branch',
          district: 'Lahore',
          tehsil: 'Lahore City',
          addressLine: '1 Partner Road, Gulberg, Lahore',
          phone: '03007654321',
          isActive: true,
        }),
      );
      await m.getRepository(PartnerMember).save(
        m.getRepository(PartnerMember).create({
          partnerId: partner.id,
          userId: partnerUser.id,
          memberRole: PartnerMemberRole.ADMIN,
          branchId: partnerBranch.id,
        }),
      );

      // ---- Courier (dashboard: courier) -------------------------------------
      const courier = await m.getRepository(CourierCompany).save(
        m.getRepository(CourierCompany).create({
          name: 'Test Express',
          code: 'TEX',
          contactPhone: '03009998888',
          contactEmail: 'courier@example.com',
          status: 'active',
          notes: 'Test courier company for final testing.',
        }),
      );
      await userRepo.save(
        userRepo.create(
          account('courier@example.com', 'Test Courier Admin', UserRole.COURIER, {
            courierId: courier.id,
            isCourierAdmin: true,
          }),
        ),
      );

      // ---- Wholesale buyer (dashboard: wholesale-buyer) ---------------------
      await userRepo.save(
        userRepo.create(account('wholesale@example.com', 'Test Wholesale Buyer', UserRole.WHOLESALE_BUYER)),
      );

      // ---- Super admin (dashboard: admin) -----------------------------------
      await userRepo.save(userRepo.create(account(ADMIN_EMAIL, 'Test Super Admin', UserRole.SUPER_ADMIN)));
    });

    const counts = await dataSource.query(
      `select
         (select count(*) from users)            as users,
         (select count(*) from categories)       as categories,
         (select count(*) from products)         as products,
         (select count(*) from product_variants) as variants,
         (select count(*) from inventories)      as inventories`,
    );
    console.log('Test data created:', counts[0]);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
