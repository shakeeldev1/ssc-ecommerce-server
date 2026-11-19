import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  SupportCategory,
  SupportPriority,
  SupportStatus,
} from '@/modules/support/enums/support-enums';

export class CreateSupportTicketDto {
  @ApiProperty({ enum: SupportCategory })
  @IsEnum(SupportCategory)
  category: SupportCategory;

  @ApiPropertyOptional({ enum: SupportPriority, description: 'Requesters may choose low or normal only' })
  @IsOptional()
  @IsEnum(SupportPriority)
  priority?: SupportPriority;

  @ApiProperty({ example: 'Card not showing in my account' })
  @IsString()
  @Length(5, 160)
  subject: string;

  @ApiProperty()
  @IsString()
  @Length(10, 5000)
  description: string;
}

export class AddSupportCommentDto {
  @ApiProperty()
  @IsString()
  @Length(1, 2000)
  body: string;

  @ApiPropertyOptional({ description: 'Staff only: an internal note the requester cannot see' })
  @IsOptional()
  @IsBoolean()
  isInternal?: boolean;
}

export class UpdateSupportTicketDto {
  @ApiPropertyOptional({ enum: SupportStatus })
  @IsOptional()
  @IsEnum(SupportStatus)
  status?: SupportStatus;

  @ApiPropertyOptional({ enum: SupportPriority })
  @IsOptional()
  @IsEnum(SupportPriority)
  priority?: SupportPriority;

  /** A staff member's user id, or null to unassign. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((dto: UpdateSupportTicketDto) => dto.assignedToUserId !== null)
  @IsUUID()
  assignedToUserId?: string | null;
}

export class ListSupportTicketsQueryDto {
  @ApiPropertyOptional({ enum: SupportStatus })
  @IsOptional()
  @IsEnum(SupportStatus)
  status?: SupportStatus;

  @ApiPropertyOptional({ enum: SupportPriority })
  @IsOptional()
  @IsEnum(SupportPriority)
  priority?: SupportPriority;

  @ApiPropertyOptional({ enum: SupportCategory })
  @IsOptional()
  @IsEnum(SupportCategory)
  category?: SupportCategory;

  /** 'me' for tickets assigned to you, 'unassigned', or a staff user id. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 64)
  assignee?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
