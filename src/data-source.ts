import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { buildDatabaseOptions } from './config/database.config';
dotenv.config();

export const AppDataSource = new DataSource(buildDatabaseOptions(__dirname));
