import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { Configuration } from '@/config/configuration';
import { buildSslOptions } from './ssl-options';

export const buildTypeOrmOptions = (
  configService: ConfigService<Configuration, true>,
): TypeOrmModuleOptions => {
  const database = configService.get('database', { infer: true });
  const { env } = configService.get('app', { infer: true });
  const isProduction = env === 'production';

  // Production schema changes go through migrations only. Auto-sync can drop columns silently.
  if (isProduction && database.synchronize) {
    throw new Error('DB_SYNCHRONIZE must be false in production. Use migrations instead.');
  }

  return {
    type: 'postgres',
    host: database.host,
    port: database.port,
    username: database.username,
    password: database.password,
    database: database.name,
    synchronize: database.synchronize,
    // Query logs can carry credential and token material as parameters, so they stay off in production.
    logging: isProduction ? false : database.logging,
    ssl: buildSslOptions(database.ssl),
    entities: [__dirname + '/../modules/**/*.entity{.ts,.js}'],
    migrations: [__dirname + '/migrations/*{.ts,.js}'],
    migrationsTableName: 'migrations_history',
  };
};
