import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { ApplyPartnerDto } from '@/modules/partners/dto/apply-partner.dto';
import { PartnerApplicationResponseDto } from '@/modules/partners/dto/partner-application-response.dto';
import { PartnerDirectoryQueryDto } from '@/modules/partners/dto/partner-directory-query.dto';
import { PartnerDirectoryItem } from '@/modules/partners/interfaces/partner-views.interface';
import { PartnersService } from '@/modules/partners/services/partners.service';

@ApiTags('partners')
@Controller('partners')
export class PartnersPublicController {
  constructor(private readonly partnersService: PartnersService) {}

  @Public()
  @Post('apply')
  @ApiOperation({
    summary: 'Apply to become a partner (creates the owner account and sends an OTP)',
  })
  apply(@Body() dto: ApplyPartnerDto): Promise<PartnerApplicationResponseDto> {
    return this.partnersService.apply(dto);
  }

  @Public()
  @Get('directory')
  @ApiOperation({
    summary: 'Approved partners offering card discounts (no commission, no owner details)',
  })
  directory(
    @Query() query: PartnerDirectoryQueryDto,
  ): Promise<PaginatedResult<PartnerDirectoryItem>> {
    return this.partnersService.listDirectory(query);
  }
}
