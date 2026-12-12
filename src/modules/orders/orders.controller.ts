import { Public } from '@/modules/auth/decorators/public.decorator';
import { OrderDeletionService } from '@/modules/orders/order-deletion.service';
import { TrackOrderDto } from '@/modules/orders/dto/track-order.dto';
import { TrackedOrderView } from '@/modules/orders/interfaces/tracked-order-view.interface';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { Permission } from '@/modules/team/enums/permission.enum';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CheckoutDto } from '@/modules/orders/dto/checkout.dto';
import { ListOrdersQueryDto } from '@/modules/orders/dto/list-orders-query.dto';
import { RejectOwnOrderDto } from '@/modules/orders/dto/reject-own-order.dto';
import { UpdateItemFulfillmentDto } from '@/modules/orders/dto/update-item-fulfillment.dto';
import { UpdateOrderStatusDto } from '@/modules/orders/dto/update-order-status.dto';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { Order } from '@/modules/orders/entities/order.entity';
import { VendorAnalytics } from '@/modules/orders/interfaces/vendor-analytics.interface';
import {
  VendorOrderDetail,
  VendorOrderView,
} from '@/modules/orders/interfaces/vendor-order-view.interface';
import { VendorOrdersQueryDto } from '@/modules/orders/dto/vendor-orders-query.dto';
import { OrdersService } from '@/modules/orders/orders.service';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { normalizeIdempotencyKey } from '@/modules/orders/utils/normalize-idempotency-key.util';
import type { OrderProgress } from '@/modules/orders/utils/order-progress.util';
import { UserRole } from '@/modules/users/enums/user-role.enum';

@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderDeletionService: OrderDeletionService,
  ) {}

  // Super admin only: a permanent delete is not something a staff permission should allow.
  @Delete(':id')
  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Permanently delete a test order and its commission records. Refused once money has moved.',
  })
  deleteOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.orderDeletionService.deleteOrder(id, user);
  }

  @Post()
  @ApiOperation({
    summary: "Checkout the current user's cart into an order",
    description:
      'Send an Idempotency-Key header to make retries safe: a repeated key returns the order it already created.',
  })
  checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CheckoutDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Order> {
    return this.ordersService.checkout(user.id, dto, normalizeIdempotencyKey(idempotencyKey));
  }

  @Get()
  @ApiOperation({ summary: "List the current user's orders" })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListOrdersQueryDto,
  ): Promise<PaginatedResult<Order>> {
    return this.ordersService.listMine(user.id, query);
  }

  @Get('admin')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'List all orders across every user' })
  listAll(@Query() query: ListOrdersQueryDto): Promise<PaginatedResult<Order>> {
    return this.ordersService.listAll(query);
  }

  @Get('vendor')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: "Orders containing the current vendor's products (their items only)" })
  listForVendor(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: VendorOrdersQueryDto,
  ): Promise<PaginatedResult<VendorOrderView>> {
    return this.ordersService.listForVendor(user.id, query);
  }

  @Get('vendor/analytics')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Dashboard analytics for the current vendor' })
  vendorAnalytics(@CurrentUser() user: AuthenticatedUser): Promise<VendorAnalytics> {
    return this.ordersService.getVendorAnalytics(user.id);
  }

  @Get('vendor/:orderId')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({
    summary: "One order with the current vendor's lines, their branches and the status history",
  })
  getVendorOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<VendorOrderDetail> {
    return this.ordersService.getVendorOrder(user.id, orderId);
  }

  @Patch(':orderId/items/:itemId/fulfillment')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor marks one of their order items packed/shipped' })
  updateItemFulfillment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateItemFulfillmentDto,
  ): Promise<OrderItem> {
    return this.ordersService.updateItemFulfillment(user.id, orderId, itemId, dto.status);
  }

  @Patch('admin/:orderId/items/:itemId/fulfillment')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({
    summary: 'Admin: mark one store-owned line of an order with vendor lines packed or shipped',
  })
  updateStoreItemFulfillment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateItemFulfillmentDto,
  ): Promise<OrderItem> {
    return this.ordersService.updateStoreItemFulfillment(user.id, orderId, itemId, dto.status);
  }

  @Public()
  @Post('track')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Track an order by order number and the email or phone used at checkout',
    description:
      'Rate limited per IP. Returns the same 404 whether the order is unknown or the contact does not match.',
  })
  trackOrder(@Body() dto: TrackOrderDto): Promise<TrackedOrderView> {
    return this.ordersService.trackOrder(dto.orderNumber, dto.contact);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get one of the current order (with items and status history)',
    description: '`cancelable` is true when the customer may cancel the order now.',
  })
  async getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Order & { cancelable: boolean; progress: OrderProgress }> {
    const order = await this.ordersService.getForUser(user.id, id);
    return Object.assign(order, {
      cancelable: this.ordersService.isCustomerCancelable(order),
      progress: await this.ordersService.progressFor(order),
    });
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel one of the current order (only while it is pending, confirmed or processing)',
  })
  cancelOwn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Order> {
    return this.ordersService.cancelByCustomer(user.id, id);
  }

  @Post('vendor/:orderId/accept')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({
    summary:
      'Vendor accepts their own lines on a cash-on-delivery order. The order is confirmed once every vendor has accepted.',
  })
  acceptOwnLines(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<Order> {
    return this.ordersService.acceptOwnLines(user.id, orderId);
  }

  @Post('vendor/:orderId/reject')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({
    summary:
      'Vendor rejects a cash-on-delivery order that contains only their lines. Mixed orders go to an admin.',
  })
  rejectOwnOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: RejectOwnOrderDto,
  ): Promise<Order> {
    return this.ordersService.rejectOwnOrder(user.id, orderId, dto.reason);
  }

  @Get('admin/:id')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Admin: one order with items and status history, whoever placed it' })
  getOneForAdmin(@Param('id', ParseUUIDPipe) id: string): Promise<Order> {
    return this.ordersService.getForAdmin(id);
  }

  @Get(':id/invoice')
  @ApiOperation({ summary: 'Get the invoice for one of the current order' })
  getInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Order> {
    return this.ordersService.getForUser(user.id, id);
  }

  @Patch(':id/status')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Move an order to a new status (order tracking)' })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ): Promise<Order> {
    // A return must go through a return request, which also records the refund.
    if (dto.status === OrderStatus.RETURNED) {
      throw new BadRequestException('Returns must be recorded through an approved return request');
    }
    return this.ordersService.updateStatusByAdmin(id, dto.status, user.id, dto.note);
  }
}
