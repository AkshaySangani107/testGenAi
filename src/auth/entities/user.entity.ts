import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export type AuthProviderType = 'github' | 'google';
export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    name: 'github_id',
    type: 'varchar',
    length: 64,
    unique: true,
    nullable: true,
  })
  githubId: string | null;

  @Column({
    name: 'google_id',
    type: 'varchar',
    length: 128,
    unique: true,
    nullable: true,
  })
  googleId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string | null;

  @Column({ type: 'varchar', length: 255 })
  login: string;

  @Column({ type: 'varchar', length: 20, default: 'github' })
  provider: AuthProviderType;

  @Column({ name: 'github_created_at', type: 'timestamp', nullable: true })
  githubCreatedAt: Date | null;

  @Column({ type: 'varchar', length: 20, default: 'user' })
  role: UserRole;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: UserStatus;

  @Column({ name: 'daily_request_limit', type: 'int', default: 100 })
  dailyRequestLimit: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
