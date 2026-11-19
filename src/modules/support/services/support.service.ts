import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { hasPermission } from '@/modules/auth/access/permissions';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  AddSupportCommentDto,
  CreateSupportTicketDto,
  ListSupportTicketsQueryDto,
  UpdateSupportTicketDto,
} from '@/modules/support/dto/support-ticket.dto';
import { SupportTicketComment } from '@/modules/support/entities/support-ticket-comment.entity';
import { SupportTicket } from '@/modules/support/entities/support-ticket.entity';
import {
  REQUESTER_PRIORITIES,
  SupportPriority,
  SupportStatus,
} from '@/modules/support/enums/support-enums';
import {
  canMoveStatus,
  newTicketNumber,
  statusAfterRequesterReply,
} from '@/modules/support/utils/support-ticket.util';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { User } from '@/modules/users/entities/user.entity';

const SUPPORT_LIST_LIMIT_DEFAULT = 20;

export interface SupportCommentView {
  id: string;
  body: string;
  isInternal: boolean;
  authorName: string | null;
  authorIsStaff: boolean;
  createdAt: Date;
}

export interface SupportTicketView {
  id: string;
  ticketNumber: string;
  category: string;
  priority: SupportPriority;
  status: SupportStatus;
  subject: string;
  description: string;
  requesterName: string | null;
  assignedToName: string | null;
  assignedToUserId: string | null;
  lastActivityAt: Date;
  resolvedAt: Date | null;
  createdAt: Date;
  comments: SupportCommentView[];
}

/** Support tickets. Requesters see their own; the support team sees and works the whole queue. */
@Injectable()
export class SupportService {
  constructor(
    @InjectRepository(SupportTicket)
    private readonly ticketsRepository: Repository<SupportTicket>,
    @InjectRepository(SupportTicketComment)
    private readonly commentsRepository: Repository<SupportTicketComment>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly auditLogService: AuditLogService,
  ) {}

  async create(actor: AuthenticatedUser, dto: CreateSupportTicketDto): Promise<SupportTicketView> {
    const priority = dto.priority ?? SupportPriority.NORMAL;
    if (!REQUESTER_PRIORITIES.includes(priority) && !isSupportStaff(actor)) {
      throw new ForbiddenException('Only the support team can set a high or urgent priority');
    }
    const now = new Date();
    const saved = await this.ticketsRepository.save(
      this.ticketsRepository.create({
        ticketNumber: newTicketNumber(now),
        requesterUserId: actor.id,
        category: dto.category,
        priority,
        status: SupportStatus.OPEN,
        subject: dto.subject.trim(),
        description: dto.description.trim(),
        assignedToUserId: null,
        resolvedAt: null,
        lastActivityAt: now,
      }),
    );
    await this.audit(actor.id, 'support.ticket_created', saved.id, { category: dto.category, priority });
    return this.view(saved.id, actor);
  }

  async listMine(actor: AuthenticatedUser): Promise<SupportTicketView[]> {
    const tickets = await this.ticketsRepository.find({
      where: { requesterUserId: actor.id },
      order: { lastActivityAt: 'DESC' },
      take: 100,
    });
    return Promise.all(tickets.map((ticket) => this.view(ticket.id, actor, { withComments: false })));
  }

  async getTicket(actor: AuthenticatedUser, id: string): Promise<SupportTicketView> {
    return this.view(id, actor, { withComments: true });
  }

  async addComment(
    actor: AuthenticatedUser,
    id: string,
    dto: AddSupportCommentDto,
  ): Promise<SupportTicketView> {
    const ticket = await this.findOrFail(id);
    const staff = isSupportStaff(actor);
    const isRequester = ticket.requesterUserId === actor.id;
    if (!staff && !isRequester) throw new NotFoundException('Ticket not found');
    if (dto.isInternal && !staff) {
      throw new ForbiddenException('Only the support team can add internal notes');
    }
    if (ticket.status === SupportStatus.CLOSED) {
      throw new ConflictException('This ticket is closed. Open a new ticket for a new problem.');
    }

    const now = new Date();
    const isInternal = Boolean(dto.isInternal);
    await this.commentsRepository.save(
      this.commentsRepository.create({
        ticketId: ticket.id,
        authorUserId: actor.id,
        body: dto.body.trim(),
        isInternal,
      }),
    );

    ticket.lastActivityAt = now;
    if (isRequester && !isInternal) {
      const next = statusAfterRequesterReply(ticket.status);
      if (next && next !== ticket.status) {
        ticket.status = next;
        if (next === SupportStatus.OPEN) ticket.resolvedAt = null;
      }
    }
    await this.ticketsRepository.save(ticket);
    return this.view(id, actor, { withComments: true });
  }

  async listForStaff(
    actor: AuthenticatedUser,
    query: ListSupportTicketsQueryDto,
  ): Promise<PaginatedResult<SupportTicketView>> {
    this.assertStaff(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? SUPPORT_LIST_LIMIT_DEFAULT;
    const builder = this.ticketsRepository
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.requester', 'requester')
      .leftJoinAndSelect('ticket.assignedTo', 'assignedTo');

    if (query.status) builder.andWhere('ticket.status = :status', { status: query.status });
    if (query.priority) builder.andWhere('ticket.priority = :priority', { priority: query.priority });
    if (query.category) builder.andWhere('ticket.category = :category', { category: query.category });
    if (query.assignee === 'me') {
      builder.andWhere('ticket.assignedToUserId = :me', { me: actor.id });
    } else if (query.assignee === 'unassigned') {
      builder.andWhere('ticket.assignedToUserId IS NULL');
    } else if (query.assignee) {
      builder.andWhere('ticket.assignedToUserId = :assignee', { assignee: query.assignee });
    }

    // Urgent first, then oldest activity, so the queue never hides a stale ticket.
    builder
      .addSelect(
        "CASE ticket.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END",
        'priority_rank',
      )
      .orderBy('priority_rank', 'ASC')
      .addOrderBy('ticket.lastActivityAt', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const [tickets, total] = await builder.getManyAndCount();
    return {
      items: tickets.map((ticket) => toListView(ticket)),
      total,
      page,
      limit,
    };
  }

  /** Staff who can be assigned tickets: super admins and team members with the support permission. */
  async listAgents(actor: AuthenticatedUser): Promise<{ id: string; name: string }[]> {
    this.assertStaff(actor);
    const users = await this.usersRepository
      .createQueryBuilder('user')
      .where('user.role = :superAdmin', { superAdmin: UserRole.SUPER_ADMIN })
      .orWhere('(user.role = :staff AND user.permissions @> CAST(:support AS jsonb))', {
        staff: UserRole.STAFF,
        support: JSON.stringify([Permission.SUPPORT]),
      })
      .orderBy('user.fullName', 'ASC')
      .getMany();
    return users.map((user) => ({ id: user.id, name: user.fullName }));
  }

  async updateByStaff(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateSupportTicketDto,
  ): Promise<SupportTicketView> {
    this.assertStaff(actor);
    const ticket = await this.findOrFail(id);
    const changes: Record<string, unknown> = {};

    if (dto.status !== undefined && dto.status !== ticket.status) {
      if (!canMoveStatus(ticket.status, dto.status)) {
        throw new UnprocessableEntityException(`A ${ticket.status} ticket cannot move to ${dto.status}`);
      }
      changes.status = { from: ticket.status, to: dto.status };
      ticket.status = dto.status;
      if (dto.status === SupportStatus.RESOLVED) ticket.resolvedAt = new Date();
      if (dto.status === SupportStatus.OPEN) ticket.resolvedAt = null;
    }
    if (dto.priority !== undefined && dto.priority !== ticket.priority) {
      changes.priority = { from: ticket.priority, to: dto.priority };
      ticket.priority = dto.priority;
    }
    if (dto.assignedToUserId !== undefined && dto.assignedToUserId !== ticket.assignedToUserId) {
      if (dto.assignedToUserId !== null) await this.assertSupportMember(dto.assignedToUserId);
      changes.assignee = { from: ticket.assignedToUserId, to: dto.assignedToUserId };
      ticket.assignedToUserId = dto.assignedToUserId;
    }

    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('Nothing to change');
    }
    ticket.lastActivityAt = new Date();
    await this.ticketsRepository.save(ticket);
    await this.audit(actor.id, 'support.ticket_updated', id, changes);
    return this.view(id, actor, { withComments: true });
  }

  // ---------------------------------------------------------------------------------------------

  private async view(
    id: string,
    actor: AuthenticatedUser,
    options: { withComments?: boolean } = {},
  ): Promise<SupportTicketView> {
    const ticket = await this.ticketsRepository.findOne({
      where: { id },
      relations: { requester: true, assignedTo: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    const staff = isSupportStaff(actor);
    if (!staff && ticket.requesterUserId !== actor.id) {
      throw new NotFoundException('Ticket not found');
    }

    const comments = options.withComments
      ? await this.visibleComments(ticket.id, staff)
      : [];
    return {
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      subject: ticket.subject,
      description: ticket.description,
      requesterName: staff ? (ticket.requester?.fullName ?? null) : null,
      assignedToName: ticket.assignedTo?.fullName ?? null,
      assignedToUserId: staff ? ticket.assignedToUserId : null,
      lastActivityAt: ticket.lastActivityAt,
      resolvedAt: ticket.resolvedAt,
      createdAt: ticket.createdAt,
      comments,
    };
  }

  /** Requesters never see internal notes. Staff see everything. */
  private async visibleComments(ticketId: string, staff: boolean): Promise<SupportCommentView[]> {
    const query: SelectQueryBuilder<SupportTicketComment> = this.commentsRepository
      .createQueryBuilder('comment')
      .leftJoinAndSelect('comment.author', 'author')
      .where('comment.ticketId = :ticketId', { ticketId })
      .orderBy('comment.createdAt', 'ASC');
    if (!staff) query.andWhere('comment.isInternal = false');
    const rows = await query.getMany();
    return rows.map((comment) => ({
      id: comment.id,
      body: comment.body,
      isInternal: comment.isInternal,
      authorName: comment.author?.fullName ?? null,
      authorIsStaff: comment.author ? isStaffRole(comment.author) : false,
      createdAt: comment.createdAt,
    }));
  }

  private async findOrFail(id: string): Promise<SupportTicket> {
    const ticket = await this.ticketsRepository.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  private assertStaff(actor: AuthenticatedUser): void {
    if (!isSupportStaff(actor)) throw new ForbiddenException('Only the support team can do this');
  }

  /** Assignees must be people who can do support work. */
  private async assertSupportMember(userId: string): Promise<void> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) throw new BadRequestException('That user does not exist');
    const canWork =
      user.role === UserRole.SUPER_ADMIN ||
      (user.role === UserRole.STAFF && (user.permissions ?? []).includes(Permission.SUPPORT));
    if (!canWork) {
      throw new BadRequestException('Tickets can only be assigned to the support team');
    }
  }

  private audit(
    actorUserId: string,
    action: string,
    entityId: string,
    newValue: Record<string, unknown>,
  ): Promise<void> {
    return this.auditLogService.record({
      actorUserId,
      action,
      entityName: 'SupportTicket',
      entityId,
      newValue,
    });
  }
}

/** Support staff: super admins, and team members who hold the support permission. */
export const isSupportStaff = (actor: AuthenticatedUser): boolean =>
  hasPermission(actor, Permission.SUPPORT);

const isStaffRole = (user: User): boolean =>
  user.role === UserRole.SUPER_ADMIN || user.role === UserRole.STAFF;

const toListView = (ticket: SupportTicket): SupportTicketView => ({
  id: ticket.id,
  ticketNumber: ticket.ticketNumber,
  category: ticket.category,
  priority: ticket.priority,
  status: ticket.status,
  subject: ticket.subject,
  description: ticket.description,
  requesterName: ticket.requester?.fullName ?? null,
  assignedToName: ticket.assignedTo?.fullName ?? null,
  assignedToUserId: ticket.assignedToUserId,
  lastActivityAt: ticket.lastActivityAt,
  resolvedAt: ticket.resolvedAt,
  createdAt: ticket.createdAt,
  comments: [],
});
