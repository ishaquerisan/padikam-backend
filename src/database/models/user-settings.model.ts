
import { Table, Column, Model, DataType, ForeignKey, BelongsTo } from 'sequelize-typescript';
import { User } from './user.model';
import { SentenceDifficulty } from './sentence.model';

@Table({
  tableName: 'user_settings',
  timestamps: true,
  underscored: true,
})
export class UserSettings extends Model {
  @Column({
    type: DataType.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  })
  id: number;

  @ForeignKey(() => User)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    unique: true,
  })
  user_id: number;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    defaultValue: 5,
    validate: {
      isIn: [[5, 10, 20, 30]],
    },
  })
  daily_target: number;

  @Column({
    type: DataType.ENUM('BEGINNER', 'INTERMEDIATE', 'ADVANCED'),
    allowNull: false,
    defaultValue: 'BEGINNER',
  })
  difficulty_level: SentenceDifficulty;

  @Column({
    type: DataType.STRING(64),
    allowNull: false,
    defaultValue: 'Asia/Kolkata',
  })
  timezone: string;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  notifications_enabled: boolean;

  @Column({
    type: DataType.STRING(5),
    allowNull: false,
    defaultValue: '18:00',
  })
  reminder_time: string; // HH:mm in 24-hour format (default 18:00 = 6:00 PM)

  @Column({
    type: DataType.DATEONLY,
    allowNull: true,
  })
  last_reminder_sent_date: string | null; // YYYY-MM-DD in user's timezone

  @BelongsTo(() => User)
  user: User;
}
