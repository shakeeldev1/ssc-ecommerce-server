import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '@/modules/orders/entities/order.entity';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { Address } from '@/modules/students/entities/address.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { User } from '@/modules/users/entities/user.entity';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { AdminUserDetail } from '@/modules/admin-details/interfaces/admin-user-detail.interface';

const RECENT_ORDER_LIMIT = 10;

@Injectable()
export class AdminUserDetailsService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(StudentProfile)
    private readonly profilesRepository: Repository<StudentProfile>,
    @InjectRepository(SmartCard) private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(Address) private readonly addressesRepository: Repository<Address>,
    @InjectRepository(Vendor) private readonly vendorsRepository: Repository<Vendor>,
    @InjectRepository(Order) private readonly ordersRepository: Repository<Order>,
  ) {}

  async getDetail(userId: string): Promise<AdminUserDetail> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const profile = await this.profilesRepository.findOne({
      where: { userId },
      relations: { institution: true, district: true, region: true },
    });

    const [cards, addresses, vendor, totalCount, recentOrders] = await Promise.all([
      profile
        ? this.cardsRepository.find({
            where: { studentProfileId: profile.id },
            order: { createdAt: 'DESC' },
            take: 10,
          })
        : Promise.resolve([] as SmartCard[]),
      profile
        ? this.addressesRepository.find({
            where: { studentProfileId: profile.id },
            order: { isDefault: 'DESC', createdAt: 'DESC' },
          })
        : Promise.resolve([] as Address[]),
      this.vendorsRepository.findOne({ where: { userId } }),
      this.ordersRepository.count({ where: { userId } }),
      this.ordersRepository.find({
        where: { userId },
        order: { createdAt: 'DESC' },
        take: RECENT_ORDER_LIMIT,
      }),
    ]);

    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        isPasswordSet: user.isPasswordSet,
        createdAt: user.createdAt,
      },
      studentProfile: profile
        ? {
            id: profile.id,
            studentIdNumber: profile.studentIdNumber,
            photoUrl: profile.photoUrl,
            dateOfBirth: profile.dateOfBirth,
            gender: profile.gender,
            holderType: profile.externalHolderType,
            institutionName: profile.institution?.name ?? profile.externalInstitutionName ?? null,
            districtName: profile.district?.name ?? null,
            regionName: profile.region?.name ?? null,
            externalClassName: profile.externalClassName,
            externalSectionName: profile.externalSectionName,
            externalRollNumber: profile.externalRollNumber,
            externalProductVariant: profile.externalProductVariant,
            externalCoverageAmount: profile.externalCoverageAmount,
            externalFatherName: profile.externalFatherName,
            externalGuardianName: profile.externalGuardianName,
            externalGuardianRelationship: profile.externalGuardianRelationship,
            externalGuardianMobile: profile.externalGuardianMobile,
            externalContactNumber: profile.externalContactNumber,
            externalEmail: profile.externalEmail,
            externalCnicNumber: profile.externalCnicNumber,
            externalBFormNumber: profile.externalBFormNumber,
            externalAddress: profile.externalAddress,
            externalCity: profile.externalCity,
          }
        : null,
      // The QR token is left out: it lets anyone holding it verify the card.
      cards: cards.map((card) => ({
        id: card.id,
        cardNumber: card.cardNumber,
        status: card.status,
        issuedAt: card.issuedAt,
        expiresAt: card.expiresAt,
      })),
      addresses: addresses.map((address) => ({
        id: address.id,
        label: address.label,
        line1: address.line1,
        line2: address.line2 ?? null,
        city: address.city,
        state: address.state,
        postalCode: address.postalCode,
        country: address.country,
        isDefault: address.isDefault,
      })),
      vendor: vendor
        ? {
            id: vendor.id,
            businessName: vendor.businessName,
            businessType: vendor.businessType,
            status: vendor.status,
            contactPhone: vendor.contactPhone,
            rejectionReason: vendor.rejectionReason,
          }
        : null,
      orders: {
        totalCount,
        recent: recentOrders.map((order) => ({
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          paymentStatus: order.paymentStatus,
          totalAmount: order.totalAmount,
          createdAt: order.createdAt,
        })),
      },
    };
  }
}
