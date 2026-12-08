import { Table, Column, Model, DataType, ForeignKey, BelongsTo } from 'sequelize-typescript';
import { User } from './user.model';

@Table({
  tableName: 'push_subscriptions',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['user_id'] },
    { fields: ['is_active'] },
    { unique: true, fields: ['endpoint_hash'] },
  ],
})
export class PushSubscription extends Model {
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
  })
  user_id: number;

  @Column({
    type: DataType.STRING(64),
    allowNull: false,
    unique: true,
  })
  endpoint_hash: string;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  endpoint: string;

  @Column({
    type: DataType.STRING(255),
    allowNull: false,
  })
  p256dh: string;

  @Column({
    type: DataType.STRING(255),
    allowNull: false,
  })
  auth: string;

  @Column({
    type: DataType.STRING(500),
    allowNull: true,
  })
  user_agent: string | null;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  is_active: boolean;

  @BelongsTo(() => User)
  user: User;
}
