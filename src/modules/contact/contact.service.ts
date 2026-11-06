import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { escapeLike } from '@/common/utils/escape-like.util';
import { CreateContactMessageDto } from '@/modules/contact/dto/create-contact-message.dto';
import { ListContactMessagesQueryDto } from '@/modules/contact/dto/list-contact-messages-query.dto';
import { ContactMessage } from '@/modules/contact/entities/contact-message.entity';

@Injectable()
export class ContactService {
  constructor(
    @InjectRepository(ContactMessage)
    private readonly messagesRepository: Repository<ContactMessage>,
  ) {}

  async create(dto: CreateContactMessageDto): Promise<ContactMessage> {
    return this.messagesRepository.save(
      this.messagesRepository.create({
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone ?? null,
        subject: dto.subject ?? null,
        message: dto.message,
      }),
    );
  }

  async listAll(query: ListContactMessagesQueryDto): Promise<PaginatedResult<ContactMessage>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const term = query.search?.trim();

    // Each field is a separate OR branch, so a match on any of them returns the message.
    let where: FindOptionsWhere<ContactMessage> | FindOptionsWhere<ContactMessage>[] = {};
    if (term) {
      const pattern = ILike(`%${escapeLike(term)}%`);
      where = [
        { fullName: pattern },
        { email: pattern },
        { subject: pattern },
        { message: pattern },
      ];
    }

    const [items, total] = await this.messagesRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { items, total, page, limit };
  }
}
