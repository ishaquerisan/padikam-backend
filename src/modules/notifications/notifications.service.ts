import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import * as webpush from 'web-push';
import { Op } from 'sequelize';
import { PushSubscription } from '../../database/models/push-subscription.model';
import { UserSettings } from '../../database/models/user-settings.model';
import { User, UserStatus } from '../../database/models/user.model';
import { DailyLesson, LessonStatus } from '../../database/models/daily-lesson.model';
import { DailyLessonSentence, LessonSentenceStatus } from '../../database/models/daily-lesson-sentence.model';
import { QuizAttempt, QuizAttemptStatus } from '../../database/models/quiz-attempt.model';
import { SubscribePushDto } from './dto/notifications.dto';
import {
  getLocalizedDateString,
  getLocalizedTimeString,
  timeStringToMinutes,
} from '../../common/utils/date.utils';
import { DEFAULT_TIMEZONE } from '../../common/constants/app.constants';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private vapidPublicKey = '';
  private isConfigured = false;
  private schedulerInterval: NodeJS.Timeout | null = null;
  private startupTimeout: NodeJS.Timeout | null = null;
  private isRunningCheck = false;

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(PushSubscription)
    private readonly pushSubscriptionModel: typeof PushSubscription,
    @InjectModel(UserSettings)
    private readonly userSettingsModel: typeof UserSettings,
    @InjectModel(User)
    private readonly userModel: typeof User,
    @InjectModel(DailyLesson)
    private readonly dailyLessonModel: typeof DailyLesson,
    @InjectModel(QuizAttempt)
    private readonly quizAttemptModel: typeof QuizAttempt,
  ) {}

  async onModuleInit() {
    const publicKey = this.configService.get<string>('VAPID_PUBLIC_KEY')?.trim();
    const privateKey = this.configService.get<string>('VAPID_PRIVATE_KEY')?.trim();
    const subject =
      this.configService.get<string>('VAPID_SUBJECT')?.trim() || 'mailto:support@padikam.app';

    if (publicKey && privateKey) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        this.vapidPublicKey = publicKey;
        this.isConfigured = true;
        this.logger.log('Web Push VAPID configured successfully');
      } catch (err: any) {
        this.logger.error(`Failed to configure Web Push VAPID: ${err?.message || err}`);
      }
    } else {
      this.logger.warn(
        'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set. Web Push notifications will be disabled until configured.',
      );
    }

    // Start daily reminder check scheduler (runs every 60 seconds)
    this.startupTimeout = setTimeout(() => {
      this.runDailyReminderCheck().catch((err) =>
        this.logger.error(`Initial daily reminder check failed: ${err?.message || err}`),
      );
      this.schedulerInterval = setInterval(() => {
        this.runDailyReminderCheck().catch((err) =>
          this.logger.error(`Scheduled daily reminder check failed: ${err?.message || err}`),
        );
      }, 60 * 1000);
    }, 15 * 1000);
  }

  onModuleDestroy() {
    if (this.startupTimeout) {
      clearTimeout(this.startupTimeout);
      this.startupTimeout = null;
    }
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
    }
  }

  private hashEndpoint(endpoint: string): string {
    return createHash('sha256').update(endpoint).digest('hex');
  }

  private formatReminderTime12h(time24: string): string {
    const [hStr, mStr] = (time24 || '18:00').split(':');
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    if (Number.isNaN(h) || Number.isNaN(m)) return '6:00 PM';
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
  }

  getVapidPublicKey() {
    return {
      configured: this.isConfigured,
      publicKey: this.isConfigured ? this.vapidPublicKey : null,
    };
  }

  async getStatus(userId: number) {
    const settings = await this.userSettingsModel.findOne({ where: { user_id: userId } });
    const activeSubscriptionsCount = await this.pushSubscriptionModel.count({
      where: { user_id: userId, is_active: true },
    });

    return {
      configured: this.isConfigured,
      notificationsEnabled: settings ? settings.notifications_enabled : true,
      reminderTime: settings?.reminder_time || '18:00',
      timezone: settings?.timezone || DEFAULT_TIMEZONE,
      activeSubscriptionsCount,
    };
  }

  async subscribe(userId: number, dto: SubscribePushDto, userAgentHeader?: string) {
    const endpointHash = this.hashEndpoint(dto.endpoint);
    const existing = await this.pushSubscriptionModel.findOne({
      where: { endpoint_hash: endpointHash },
    });

    if (existing) {
      existing.user_id = userId;
      existing.endpoint = dto.endpoint;
      existing.p256dh = dto.keys.p256dh;
      existing.auth = dto.keys.auth;
      existing.user_agent = (dto.userAgent || userAgentHeader || existing.user_agent || '').slice(0, 500) || null;
      existing.is_active = true;
      await existing.save();
    } else {
      await this.pushSubscriptionModel.create({
        user_id: userId,
        endpoint_hash: endpointHash,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        user_agent: (dto.userAgent || userAgentHeader || '').slice(0, 500) || null,
        is_active: true,
      });
    }

    // Sync user's timezone if provided and valid
    if (dto.timezone) {
      try {
        Intl.DateTimeFormat('en-CA', { timeZone: dto.timezone });
        const settings = await this.userSettingsModel.findOne({ where: { user_id: userId } });
        if (settings && settings.timezone !== dto.timezone) {
          settings.timezone = dto.timezone;
          await settings.save();
        }
      } catch {
        // Ignore invalid timezone string
      }
    }

    const activeSubscriptionsCount = await this.pushSubscriptionModel.count({
      where: { user_id: userId, is_active: true },
    });

    return {
      subscribed: true,
      activeSubscriptionsCount,
    };
  }

  async unsubscribe(userId: number, endpoint: string) {
    const endpointHash = this.hashEndpoint(endpoint);
    await this.pushSubscriptionModel.destroy({
      where: {
        user_id: userId,
        endpoint_hash: endpointHash,
      },
    });

    const activeSubscriptionsCount = await this.pushSubscriptionModel.count({
      where: { user_id: userId, is_active: true },
    });

    return {
      unsubscribed: true,
      activeSubscriptionsCount,
    };
  }

  async sendPushToUser(userId: number, payload: PushPayload): Promise<{ sentCount: number; failedCount: number }> {
    if (!this.isConfigured) {
      return { sentCount: 0, failedCount: 0 };
    }

    const subscriptions = await this.pushSubscriptionModel.findAll({
      where: { user_id: userId, is_active: true },
    });

    if (subscriptions.length === 0) {
      return { sentCount: 0, failedCount: 0 };
    }

    const serialized = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || '/app/lesson',
      tag: payload.tag || 'padikam-reminder',
      icon: payload.icon || '/icons/icon-192.png',
      badge: payload.badge || '/icons/icon-192.png',
    });

    let sentCount = 0;
    let failedCount = 0;

    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          serialized,
          { TTL: 60 * 60 * 6 }, // 6 hours TTL
        );
        sentCount++;
      } catch (err: any) {
        failedCount++;
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          // Subscription expired or revoked by browser — deactivate/remove
          await sub.destroy();
          this.logger.log(`Removed expired push subscription #${sub.id} for user #${userId}`);
        } else {
          this.logger.warn(
            `Push delivery failed for user #${userId} sub #${sub.id} (status ${statusCode || 'unknown'}): ${err?.message || err}`,
          );
        }
      }
    }

    return { sentCount, failedCount };
  }

  async sendTestNotification(userId: number) {
    if (!this.isConfigured) {
      return {
        sent: false,
        message: 'Push notifications are not configured on the server (missing VAPID keys).',
      };
    }

    const settings = await this.userSettingsModel.findOne({ where: { user_id: userId } });
    const formattedTime = this.formatReminderTime12h(settings?.reminder_time || '18:00');

    const result = await this.sendPushToUser(userId, {
      title: 'Padikam Daily Reminder',
      body: `Notifications are active! If you haven't practiced, we'll remind you daily at ${formattedTime}.`,
      url: '/app/lesson',
      tag: 'padikam-test-notification',
    });

    if (result.sentCount === 0) {
      return {
        sent: false,
        message: 'No active browser/device push subscription found. Please enable notifications on this device first.',
      };
    }

    return {
      sent: true,
      sentCount: result.sentCount,
      message: `Test notification sent to ${result.sentCount} device(s)!`,
    };
  }

  /**
   * Determines whether a user has performed daily learning work today
   * (learned at least 1 sentence, completed today's lesson, or completed a quiz today).
   */
  async hasUserPracticedToday(userId: number, todayStr: string, timeZone: string): Promise<boolean> {
    const todayLesson = await this.dailyLessonModel.findOne({
      where: { user_id: userId, lesson_date: todayStr },
      include: [
        {
          model: DailyLessonSentence,
          as: 'sentences',
          attributes: ['id', 'status'],
        },
      ],
    });

    if (todayLesson) {
      if (todayLesson.status === LessonStatus.COMPLETED) {
        return true;
      }
      const learnedCount =
        todayLesson.sentences?.filter((s) => s.status === LessonSentenceStatus.LEARNED).length || 0;
      if (learnedCount > 0) {
        return true;
      }
    }

    // Also check if the user completed a quiz today (within the last 36 hours, matched by localized date)
    const since = new Date(Date.now() - 36 * 60 * 60 * 1000);
    const recentQuizzes = await this.quizAttemptModel.findAll({
      where: {
        user_id: userId,
        status: QuizAttemptStatus.COMPLETED,
        completed_at: { [Op.gte]: since },
      },
      attributes: ['id', 'completed_at'],
    });

    for (const q of recentQuizzes) {
      if (q.completed_at && getLocalizedDateString(timeZone, new Date(q.completed_at)) === todayStr) {
        return true;
      }
    }

    return false;
  }

  /**
   * Periodic check (every minute) that finds all active users with notifications enabled
   * whose local time has reached their configured reminder_time, who haven't been reminded
   * today, and who haven't completed any daily practice today.
   */
  async runDailyReminderCheck(): Promise<void> {
    if (!this.isConfigured || this.isRunningCheck) {
      return;
    }

    this.isRunningCheck = true;
    try {
      const now = new Date();

      const eligibleSettings = await this.userSettingsModel.findAll({
        where: { notifications_enabled: true },
        include: [
          {
            model: User,
            required: true,
            where: { status: UserStatus.ACTIVE },
            attributes: ['id', 'name', 'email'],
            include: [
              {
                model: PushSubscription,
                required: true,
                where: { is_active: true },
                attributes: ['id'],
              },
            ],
          },
        ],
      });

      for (const settings of eligibleSettings) {
        try {
          const user = settings.user;
          if (!user) continue;

          const timeZone = settings.timezone || DEFAULT_TIMEZONE;
          const todayStr = getLocalizedDateString(timeZone, now);

          // Already sent today
          if (settings.last_reminder_sent_date === todayStr) {
            continue;
          }

          const currentTimeStr = getLocalizedTimeString(timeZone, now);
          const currentMinutes = timeStringToMinutes(currentTimeStr);
          const targetMinutes = timeStringToMinutes(settings.reminder_time || '18:00');

          // Deliver within a 60-minute window starting at the user's configured reminder_time
          if (currentMinutes < targetMinutes || currentMinutes >= targetMinutes + 60) {
            continue;
          }

          const practicedToday = await this.hasUserPracticedToday(user.id, todayStr, timeZone);
          if (practicedToday) {
            continue;
          }

          const firstName = (user.name || 'Learner').trim().split(/\s+/)[0];
          const { sentCount } = await this.sendPushToUser(user.id, {
            title: 'Padikam Daily Reminder',
            body: `Hi ${firstName}! You haven't used Padikam for today's daily practice yet. Spend 2 minutes learning today's sentences!`,
            url: '/app/lesson',
            tag: `padikam-daily-reminder-${todayStr}`,
          });

          if (sentCount > 0) {
            settings.last_reminder_sent_date = todayStr;
            await settings.save();
            this.logger.log(
              `Sent daily reminder to user #${user.id} (${user.email}) for ${todayStr} at local time ${currentTimeStr} (${timeZone})`,
            );
          }
        } catch (userErr: any) {
          this.logger.error(
            `Error processing daily reminder for user_settings #${settings.id}: ${userErr?.message || userErr}`,
          );
        }
      }
    } finally {
      this.isRunningCheck = false;
    }
  }
}
