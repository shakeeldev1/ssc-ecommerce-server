import { plainToInstance } from 'class-transformer';
import { describe, expect, it } from 'vitest';
import { ListContactMessagesQueryDto } from '@/modules/contact/dto/list-contact-messages-query.dto';

describe('ListContactMessagesQueryDto', () => {
  it('defaults to page 1 with 20 items per page', () => {
    const query = plainToInstance(ListContactMessagesQueryDto, {});
    expect(query.page).toBe(1);
    expect(query.limit).toBe(20);
    expect(query.search).toBeUndefined();
  });

  it('converts numeric query strings', () => {
    const query = plainToInstance(ListContactMessagesQueryDto, { page: '3', limit: '50' });
    expect(query.page).toBe(3);
    expect(query.limit).toBe(50);
  });
});
