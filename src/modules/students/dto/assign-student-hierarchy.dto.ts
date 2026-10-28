import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** Admin-only: the school, district and region that decide a student's commission tiers. */
export class AssignStudentHierarchyDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  institutionId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  districtId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  regionId?: string | null;
}
