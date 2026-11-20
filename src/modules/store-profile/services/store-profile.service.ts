import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UpdateStoreProfileDto } from '@/modules/store-profile/dto/store-profile.dto';
import { StoreProfile } from '@/modules/store-profile/entities/store-profile.entity';

const STORE_KEY = 'store';

@Injectable()
export class StoreProfileService {
  constructor(
    @InjectRepository(StoreProfile)
    private readonly repository: Repository<StoreProfile>,
    private readonly auditLogService: AuditLogService,
  ) {}

  /** The store's details, or null until an admin has entered them. */
  get(): Promise<StoreProfile | null> {
    return this.repository.findOne({ where: { key: STORE_KEY } });
  }

  async update(actor: AuthenticatedUser, dto: UpdateStoreProfileDto): Promise<StoreProfile> {
    const existing = await this.get();
    const before = existing ? { name: existing.name, addressLine1: existing.addressLine1 } : null;
    const profile = existing ?? this.repository.create({ key: STORE_KEY });

    profile.name = dto.name;
    profile.phone = dto.phone;
    profile.addressLine1 = dto.addressLine1;
    profile.addressLine2 = dto.addressLine2 || null;
    profile.city = dto.city;
    profile.state = dto.state;
    profile.postalCode = dto.postalCode || null;
    profile.country = dto.country || 'Pakistan';

    const saved = await this.repository.save(profile);
    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'store_profile.updated',
      entityName: 'StoreProfile',
      entityId: saved.id,
      previousValue: before,
      newValue: { name: saved.name, addressLine1: saved.addressLine1, city: saved.city },
    });
    return saved;
  }
}
