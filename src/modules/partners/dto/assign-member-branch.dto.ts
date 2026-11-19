import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';

export class AssignMemberBranchDto {
  /** The branch the member works at. Send null to let the member work at every branch. */
  @ApiProperty({ nullable: true, example: null })
  @ValidateIf((dto: AssignMemberBranchDto) => dto.branchId !== null)
  @IsUUID()
  branchId: string | null;
}
