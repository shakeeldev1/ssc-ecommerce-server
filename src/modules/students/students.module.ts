import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { DirectoryModule } from '@/modules/directory/directory.module';
import { MediaModule } from '@/modules/media/media.module';
import { Address } from '@/modules/students/entities/address.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { StudentHierarchyAdminController } from '@/modules/students/student-hierarchy-admin.controller';
import { StudentsController } from '@/modules/students/students.controller';
import { StudentsService } from '@/modules/students/students.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([StudentProfile, Address]),
    DirectoryModule,
    MediaModule,
    AuditLogModule,
  ],
  controllers: [StudentsController, StudentHierarchyAdminController],
  providers: [StudentsService],
  exports: [StudentsService],
})
export class StudentsModule {}
