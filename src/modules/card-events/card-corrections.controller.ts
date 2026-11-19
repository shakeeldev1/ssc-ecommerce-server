import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { CardStatusCorrection } from '@/modules/card-events/entities/card-status-correction.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';

const MAX_ROWS = 500;

/** Admin review of statuses SSC changed on the card system's word. */
@ApiTags('admin')
@Controller('admin/card-corrections')
export class CardCorrectionsController {
  constructor(
    @InjectRepository(CardStatusCorrection)
    private readonly correctionsRepository: Repository<CardStatusCorrection>,
  ) {}

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Get()
  @ApiOperation({ summary: 'Recent card status corrections made from the card system' })
  async list(
    @Query('source') source?: string,
    @Query('limit') limit = '100',
  ): Promise<
    Array<{
      id: string;
      cardNumber: string;
      oldStatus: string;
      newStatus: string;
      source: string;
      createdAt: Date;
    }>
  > {
    const take = Math.min(Math.max(Number(limit) || 100, 1), MAX_ROWS);
    const where = source === 'event' || source === 'reconciliation' ? { source } : {};
    return this.correctionsRepository.find({ where, order: { createdAt: 'DESC' }, take });
  }
}
