import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { TeamController } from '@/modules/team/team.controller';
import { TeamService } from '@/modules/team/team.service';
import { User } from '@/modules/users/entities/user.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User]), AuditLogModule],
  controllers: [TeamController],
  providers: [TeamService],
})
export class TeamModule {}
