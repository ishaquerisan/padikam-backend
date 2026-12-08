import { Controller, Get, Post, Body, Headers } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { SubscribePushDto, UnsubscribePushDto } from './dto/notifications.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { User } from '../../database/models/user.model';

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Public()
  @Get('vapid-public-key')
  @ApiOperation({ summary: 'Get VAPID public key for Web Push subscription' })
  getVapidPublicKey() {
    return this.notificationsService.getVapidPublicKey();
  }

  @ApiBearerAuth()
  @Get('status')
  @ApiOperation({ summary: 'Get current user notification and push subscription status' })
  async getStatus(@CurrentUser() user: User) {
    return this.notificationsService.getStatus(user.id);
  }

  @ApiBearerAuth()
  @Post('subscribe')
  @ApiOperation({ summary: 'Register or update a browser/PWA Web Push subscription' })
  async subscribe(
    @CurrentUser() user: User,
    @Body() dto: SubscribePushDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.notificationsService.subscribe(user.id, dto, userAgent);
  }

  @ApiBearerAuth()
  @Post('unsubscribe')
  @ApiOperation({ summary: 'Remove a browser/PWA Web Push subscription' })
  async unsubscribe(
    @CurrentUser() user: User,
    @Body() dto: UnsubscribePushDto,
  ) {
    return this.notificationsService.unsubscribe(user.id, dto.endpoint);
  }

  @ApiBearerAuth()
  @Post('test')
  @ApiOperation({ summary: 'Send a test push notification to current user devices' })
  async sendTest(@CurrentUser() user: User) {
    return this.notificationsService.sendTestNotification(user.id);
  }
}
