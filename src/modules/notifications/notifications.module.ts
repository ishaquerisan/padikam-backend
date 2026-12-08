import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { PushSubscription } from '../../database/models/push-subscription.model';
import { UserSettings } from '../../database/models/user-settings.model';
import { User } from '../../database/models/user.model';
import { DailyLesson } from '../../database/models/daily-lesson.model';
import { DailyLessonSentence } from '../../database/models/daily-lesson-sentence.model';
import { QuizAttempt } from '../../database/models/quiz-attempt.model';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [
    SequelizeModule.forFeature([
      PushSubscription,
      UserSettings,
      User,
      DailyLesson,
      DailyLessonSentence,
      QuizAttempt,
    ]),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
