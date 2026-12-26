import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import type { DeviceClientType } from './device-authorization.entity';

@Entity('sessions')
export class Session {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Index()
  @Column({ name: 'family_id', type: 'uuid' })
  familyId: string;

  @Index()
  @Column({ name: 'refresh_hash', type: 'varchar', length: 64 })
  refreshHash: string;

  @Column({
    name: 'previous_refresh_hash',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  previousRefreshHash: string | null;

  @Column({ name: 'rotated_at', type: 'timestamp', nullable: true })
  rotatedAt: Date | null;

  @Column({ name: 'client_type', type: 'varchar', length: 20 })
  clientType: DeviceClientType;

  @Column({ name: 'device_label', type: 'varchar', length: 120 })
  deviceLabel: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ name: 'last_used_at', type: 'timestamp', default: () => 'now()' })
  lastUsedAt: Date;

  @Column({ name: 'expires_at', type: 'timestamp' })
  expiresAt: Date;

  @Column({ name: 'absolute_expires_at', type: 'timestamp' })
  absoluteExpiresAt: Date;

  @Column({ name: 'revoked_at', type: 'timestamp', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'replaced_by', type: 'uuid', nullable: true })
  replacedBy: string | null;
}
