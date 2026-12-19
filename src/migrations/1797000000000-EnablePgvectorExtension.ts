import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnablePgvectorExtension1797000000000 implements MigrationInterface {
  name = 'EnablePgvectorExtension1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS vector`);
  }

  public async down(): Promise<void> {
    // Keep vector extension installed to avoid breaking dependent tables/queries
  }
}
