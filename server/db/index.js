import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getDatabaseConfig, databaseClients } from './adapter.js';
import { createPostgresAdapter } from './postgres-adapter.js';
import { createSqliteAsyncAdapter } from './sqlite-async-adapter.js';
import { schemaSql } from './schema.js';
import { runMigrations } from './migrations.js';

dotenv.config();

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.join(currentDirectory, '../../data');

/**
 * Create either database adapter with the same async interface.
 * Use DATABASE_CLIENT=sqlite or DATABASE_CLIENT=postgres.
 */
export async function initializeDatabase(
  defaultSqlitePath = path.join(dataDirectory, 'invoices.db'),
) {
  const configuration = getDatabaseConfig();

  if (configuration.client === databaseClients.POSTGRES) {
    const database = createPostgresAdapter({
      connectionString: configuration.url,
    });

    try {
      await database.ping();
      const baseline = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?',
        [1],
      );

      if (!baseline) {
        throw new Error(
          'PostgreSQL baseline missing. Initialize the hosted database first.',
        );
      }

      // Invoice-numbering and finite recurring schedules depend on these migrations.
      const numbering = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [2]
      );
      if (!numbering) {
        throw new Error('PostgreSQL business numbering migration missing. Run scripts/apply-remote-numbering-pg.js.');
      }
      const recurringDuration = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [3]
      );
      if (!recurringDuration) {
        throw new Error('PostgreSQL recurring duration migration missing. Run scripts/apply-remote-recurring-duration-pg.js.');
      }
      const paymentScope = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [4]
      );
      if (!paymentScope) {
        throw new Error('PostgreSQL payment scope migration missing. Run scripts/apply-remote-payment-scope-pg.js.');
      }
      const invoiceNumberScope = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [5]
      );
      if (!invoiceNumberScope) {
        throw new Error('PostgreSQL invoice-number scope migration missing. Run scripts/apply-remote-invoice-number-scope-pg.js.');
      }
      const invoiceDiscount = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [6]
      );
      if (!invoiceDiscount) {
        throw new Error('PostgreSQL invoice discount migration missing. Run scripts/apply-remote-invoice-discount-pg.js.');
      }
      const invoiceFinancialSnapshot = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [7]
      );
      if (!invoiceFinancialSnapshot) {
        throw new Error('PostgreSQL invoice financial snapshot migration missing. Run scripts/apply-remote-invoice-financial-snapshot-pg.js.');
      }
      const invoicePaymentReminders = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [8]
      );
      if (!invoicePaymentReminders) {
        throw new Error('PostgreSQL invoice payment reminders migration missing. Run scripts/apply-remote-invoice-payment-reminders-pg.js.');
      }
      const platformEmailTemplateDefaults = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [9]
      );
      if (!platformEmailTemplateDefaults) {
        throw new Error('PostgreSQL platform email template defaults migration missing. Run scripts/apply-remote-platform-email-template-defaults-pg.js.');
      }
      const voidedInvoiceReplacements = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [10]
      );
      if (!voidedInvoiceReplacements) {
        throw new Error('PostgreSQL voided invoice replacement migration missing. Run scripts/apply-remote-voided-invoice-replacements-pg.js.');
      }
      const separateVoidEmailTemplates = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [11]
      );
      if (!separateVoidEmailTemplates) {
        throw new Error('PostgreSQL separate void email template migration missing. Run scripts/apply-remote-separate-void-email-templates-pg.js.');
      }
      const businessProfileLimits = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [12]
      );
      if (!businessProfileLimits) {
        throw new Error('PostgreSQL business profile limits migration missing. Run scripts/apply-remote-business-profile-limits-pg.js.');
      }
      const recurringSourceLinks = await database.maybeOne(
        'SELECT version FROM postgres_schema_migrations WHERE version = ?', [13]
      );
      if (!recurringSourceLinks) {
        throw new Error('PostgreSQL recurring source invoice links migration missing. Run scripts/apply-remote-recurring-source-links-pg.js.');
      }
      const onboarding = await database.maybeOne('SELECT version FROM postgres_schema_migrations WHERE version = ?', [14]);
      if (!onboarding) throw new Error('PostgreSQL onboarding migration missing. Run scripts/apply-remote-onboarding-pg.js.');
      const onboardingControls = await database.maybeOne('SELECT version FROM postgres_schema_migrations WHERE version = ?', [15]);
      if (!onboardingControls) throw new Error('PostgreSQL tour controls migration missing. Run scripts/apply-remote-onboarding-controls-pg.js.');
      return database;
    } catch (error) {
      await database.close();
      throw error;
    }
  }

  fs.mkdirSync(dataDirectory, { recursive: true });

  const sqlitePath = configuration.sqlitePath || defaultSqlitePath;
  const sqliteExists = fs.existsSync(sqlitePath) &&
    fs.statSync(sqlitePath).size > 0;

  const { default: BetterSqlite3 } = await import('better-sqlite3');
  const connection = new BetterSqlite3(sqlitePath);

  try {
    connection.pragma('foreign_keys = ON');

    if (!sqliteExists) {
      connection.exec(schemaSql);
    }

    // Historical SQLite migrations remain synchronous and must run only here.
    runMigrations(connection);

    return createSqliteAsyncAdapter(connection);
  } catch (error) {
    connection.close();
    throw error;
  }
}
