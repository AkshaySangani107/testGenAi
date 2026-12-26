import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

export type DeviceClientType = 'cli' | 'vscode';
export type DeviceAuthStatus =
  'pending' | 'approved' | 'denied' | 'expired' | 'consumed';

@Entity('device_authorizations')
export class DeviceAuthorization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    name: 'device_code_hash',
    type: 'varchar',
    length: 64,
    unique: true,
  })
  deviceCodeHash: string;

  @Column({ name: 'user_code', type: 'varchar', length: 16, unique: true })
  userCode: string;

  @Column({ name: 'client_type', type: 'varchar', length: 20 })
  clientType: DeviceClientType;

  @Column({ name: 'device_label', type: 'varchar', length: 120 })
  deviceLabel: string;

  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status: DeviceAuthStatus;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ name: 'expires_at', type: 'timestamp' })
  expiresAt: Date;

  @Column({ name: 'interval_seconds', type: 'int', default: 5 })
  intervalSeconds: number;

  @Column({ name: 'last_polled_at', type: 'timestamp', nullable: true })
  lastPolledAt: Date | null;

  @Column({ name: 'created_ip', type: 'varchar', length: 64, nullable: true })
  createdIp: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
