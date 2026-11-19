import { Injectable } from '@nestjs/common';
import { toCsv, type CsvColumn } from '@/common/utils/csv.util';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { PartnerReportsService } from '@/modules/partners/services/partner-reports.service';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { pktDateOf } from '@/modules/partners/utils/pkt-date.util';

/** CSV export of a partner's completed sales. Commission is included for partner admins only. */
@Injectable()
export class PartnerSalesCsvService {
  constructor(
    private readonly reports: PartnerReportsService,
    private readonly partnersService: PartnersService,
  ) {}

  async build(userId: string, from?: string, to?: string): Promise<string> {
    const { member } = await this.partnersService.getMembership(userId);
    const showCommission = member.memberRole === PartnerMemberRole.ADMIN;
    const rows = await this.reports.transactionsForCsv(userId, from, to);

    const columns: CsvColumn<PartnerTransaction>[] = [
      { header: 'Invoice', value: (tx) => tx.invoiceNumber },
      { header: 'Date (PKT)', value: (tx) => pktDateOf(tx.createdAt) },
      { header: 'Branch', value: (tx) => tx.branch?.name ?? 'Business level' },
      { header: 'Offer', value: (tx) => tx.offerNameSnapshot ?? '' },
      { header: 'Card number', value: (tx) => tx.cardNumber },
      { header: 'Bill', value: (tx) => tx.billAmount },
      { header: 'Discount', value: (tx) => tx.discountAmount },
      { header: 'Net', value: (tx) => tx.netAmount },
      ...(showCommission
        ? [{ header: 'Commission', value: (tx: PartnerTransaction) => tx.commissionAmount }]
        : []),
    ];
    return toCsv(rows, columns);
  }
}
