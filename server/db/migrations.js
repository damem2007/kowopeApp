import { encryptValue } from '../security/crypto.js'
import { randomUUID } from 'node:crypto'

import crypto from 'node:crypto'

const migrations = [
  {
    version: 1,
    apply(db) {
      const addColumnIfMissing = (table, column, definition) => {
        const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column)
        if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
      }
      addColumnIfMissing('clients', 'address', "TEXT DEFAULT ''")
      addColumnIfMissing('invoices', 'client_id', 'INTEGER REFERENCES clients(id)')
      addColumnIfMissing('invoices', 'currency', "TEXT NOT NULL DEFAULT 'USD'")
      addColumnIfMissing('invoices', 'payment_instructions', "TEXT DEFAULT ''")
    },
  },
  {
    version: 2,
    apply(db) {
      const dueDateColumn = db.prepare('PRAGMA table_info(invoices)').all().find((column) => column.name === 'due_date')
      if (dueDateColumn?.notnull) db.transaction(() => {
      db.exec('ALTER TABLE invoices RENAME TO invoices_legacy_due_date')
      db.exec(`CREATE TABLE invoices (
        id TEXT PRIMARY KEY,
        number TEXT UNIQUE NOT NULL,
        client_name TEXT NOT NULL,
        client_email TEXT NOT NULL,
        description TEXT NOT NULL,
        amount REAL NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        payment_instructions TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'Draft',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        sent_at TEXT,
        client_id TEXT REFERENCES clients(id)
      )`)
      db.exec(`INSERT INTO invoices (id, number, client_name, client_email, description, amount, currency, payment_instructions, due_date, status, created_at, sent_at, client_id)
        SELECT id, number, client_name, client_email, description, amount, currency, payment_instructions, NULLIF(due_date, ''), status, created_at, sent_at, client_id
        FROM invoices_legacy_due_date`)
      db.exec('DROP TABLE invoices_legacy_due_date')
      })()
    },
  },
  {
    version: 3,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS line_items (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, description TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 1, unit_price REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
      db.exec(`CREATE TABLE IF NOT EXISTS recurring_schedules (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL REFERENCES clients(id), business_id INTEGER, description TEXT NOT NULL, frequency TEXT NOT NULL, currency_code TEXT NOT NULL DEFAULT 'USD', status TEXT NOT NULL DEFAULT 'active', next_run_at TEXT NOT NULL, auto_send INTEGER NOT NULL DEFAULT 0, source_invoice_id TEXT REFERENCES invoices(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
      db.exec(`CREATE TABLE IF NOT EXISTS schedule_price_history (id INTEGER PRIMARY KEY AUTOINCREMENT, schedule_id INTEGER NOT NULL REFERENCES recurring_schedules(id) ON DELETE CASCADE, amount REAL NOT NULL, effective_from TEXT NOT NULL, price_change_note INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
      db.exec(`CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id TEXT NOT NULL REFERENCES invoices(id), client_id TEXT REFERENCES clients(id), date TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'Manual', method TEXT, amount REAL NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
      const columns = db.prepare('PRAGMA table_info(invoices)').all()
      if (!columns.some((column) => column.name === 'schedule_id')) db.exec('ALTER TABLE invoices ADD COLUMN schedule_id INTEGER REFERENCES recurring_schedules(id)')
      if (!columns.some((column) => column.name === 'is_past')) db.exec('ALTER TABLE invoices ADD COLUMN is_past INTEGER NOT NULL DEFAULT 0')
      if (!columns.some((column) => column.name === 'issue_date')) db.exec('ALTER TABLE invoices ADD COLUMN issue_date TEXT')
      if (!columns.some((column) => column.name === 'paid_at')) db.exec('ALTER TABLE invoices ADD COLUMN paid_at TEXT')
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_schedule_run ON invoices(schedule_id, issue_date) WHERE schedule_id IS NOT NULL AND issue_date IS NOT NULL')
    },
  },
  {
    version: 4,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS integrations (provider TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'not_connected', account_label TEXT, config_json TEXT NOT NULL DEFAULT '{}', connected_at TEXT, last_error TEXT)`)
    },
  },
  {
    version: 5,
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(business_profile)').all()
      if (!columns.some((column) => column.name === 'invoice_prefix')) db.exec("ALTER TABLE business_profile ADD COLUMN invoice_prefix TEXT NOT NULL DEFAULT 'INV-'")
      if (!columns.some((column) => column.name === 'invoice_number_padding')) db.exec('ALTER TABLE business_profile ADD COLUMN invoice_number_padding INTEGER NOT NULL DEFAULT 4')
      if (!columns.some((column) => column.name === 'invoice_number_format')) db.exec("ALTER TABLE business_profile ADD COLUMN invoice_number_format TEXT NOT NULL DEFAULT '{PREFIX}{YYYY}-{NUMBER}'")
      if (!columns.some((column) => column.name === 'preferred_email_provider')) db.exec('ALTER TABLE business_profile ADD COLUMN preferred_email_provider TEXT')
    },
  },
  {
    version: 6,
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(business_profile)').all()
      if (!columns.some((column) => column.name === 'default_currency')) db.exec("ALTER TABLE business_profile ADD COLUMN default_currency TEXT NOT NULL DEFAULT 'USD'")
      db.exec(`CREATE TABLE IF NOT EXISTS currencies (code TEXT PRIMARY KEY, name TEXT NOT NULL, sign TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
      db.exec("INSERT OR IGNORE INTO currencies (code, name, sign) VALUES ('USD', 'US dollar', '$'), ('CAD', 'Canadian dollar', 'CA$'), ('EUR', 'Euro', '€')")
    },
  },
  {
    version: 7,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS backup_settings (id INTEGER PRIMARY KEY CHECK (id = 1), recipient_email TEXT NOT NULL, interval_days INTEGER NOT NULL DEFAULT 14, enabled INTEGER NOT NULL DEFAULT 1, last_sent_at TEXT, next_run_at TEXT NOT NULL)`)
      const existingSettings = db.prepare('SELECT id FROM backup_settings WHERE id = 1').get()
      if (!existingSettings) {
        const nextRun = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
        db.prepare('INSERT INTO backup_settings (id, recipient_email, interval_days, enabled, next_run_at) VALUES (1, ?, 14, 1, ?)').run('dahunsi.damilola@outlook.com', nextRun)
      }
    },
  },
  {
    version: 8,
    apply(db) {
      const encryptExisting = (table, fields, key = 'id') => {
        const rows = db.prepare(`SELECT * FROM ${table}`).all()
        const update = db.prepare(`UPDATE ${table} SET ${fields.map(field => `${field} = ?`).join(', ')} WHERE ${key} = ?`)
        rows.forEach(row => update.run(...fields.map(field => encryptValue(row[field])), row[key]))
      }
      encryptExisting('business_profile', ['name', 'address', 'email', 'phone', 'payment_instructions'])
      encryptExisting('invoices', ['client_name', 'client_email', 'description', 'payment_instructions'])
      encryptExisting('line_items', ['description'])
      encryptExisting('recurring_schedules', ['description'])
      const integrations = db.prepare('SELECT provider, config_json FROM integrations').all()
      const updateIntegration = db.prepare('UPDATE integrations SET config_json = ? WHERE provider = ?')
      integrations.forEach(row => updateIntegration.run(encryptValue(row.config_json || '{}'), row.provider))
    },
  },
  {
    version: 9,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
    },
  },
  {
    version: 10,
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(business_profile)').all()
      if (!columns.some((column) => column.name === 'allow_user_signup')) db.exec('ALTER TABLE business_profile ADD COLUMN allow_user_signup INTEGER NOT NULL DEFAULT 0')
      const userColumns = db.prepare('PRAGMA table_info(users)').all()
      if (!userColumns.some((column) => column.name === 'role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'")
    },
  },
  {
    version: 11,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS security_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        reset_token_minutes INTEGER NOT NULL DEFAULT 15,
        password_min_length INTEGER NOT NULL DEFAULT 12,
        require_uppercase INTEGER NOT NULL DEFAULT 0,
        require_lowercase INTEGER NOT NULL DEFAULT 0,
        require_number INTEGER NOT NULL DEFAULT 0,
        require_symbol INTEGER NOT NULL DEFAULT 0
      )`)
      db.prepare('INSERT OR IGNORE INTO security_settings (id) VALUES (1)').run()
    },
  },
  {
    // Repair migration for databases where an earlier migration was recorded
    // before all business-profile columns were successfully created.
    version: 12,
    apply(db) {
      const businessProfileColumns = db.prepare('PRAGMA table_info(business_profile)').all()
      if (!businessProfileColumns.some((column) => column.name === 'preferred_email_provider')) {
        db.exec('ALTER TABLE business_profile ADD COLUMN preferred_email_provider TEXT')
      }
    },
  },
  {
    version: 13,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS organizations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      db.exec(`CREATE TABLE IF NOT EXISTS organization_members (
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        membership_role TEXT NOT NULL DEFAULT 'member',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (organization_id, user_id),
        UNIQUE (user_id)
      )`)

      const addOrganizationId = (table) => {
        const columns = db.prepare(`PRAGMA table_info(${table})`).all()
        if (!columns.some((column) => column.name === 'organization_id')) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN organization_id INTEGER REFERENCES organizations(id)`)
        }
      }

      for (const table of ['business_profile', 'clients', 'invoices', 'payments', 'recurring_schedules', 'currencies', 'integrations']) {
        addOrganizationId(table)
      }
    },
  },
  {
    version: 14,
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(clients)').all()
      if (!columns.some((column) => column.name === 'created_by_user_id')) {
        db.exec('ALTER TABLE clients ADD COLUMN created_by_user_id TEXT REFERENCES users(id)')
      }
    },
  },
  {
    version: 15,
    apply(db) {
      const userColumns = db.prepare('PRAGMA table_info(users)').all()
      if (!userColumns.some((column) => column.name === 'email_verified_at')) {
        db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT')
      }
      db.exec(`CREATE TABLE IF NOT EXISTS email_verification_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
    },
  },
  {
    version: 16,
    apply(db) {
      const owner = db.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1").get()
      db.exec('ALTER TABLE currencies RENAME TO currencies_legacy')
      db.exec(`CREATE TABLE currencies (
        code TEXT NOT NULL,
        user_id TEXT REFERENCES users(id),
        organization_id INTEGER REFERENCES organizations(id),
        name TEXT NOT NULL,
        sign TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (code, user_id)
      )`)
      db.prepare(`INSERT INTO currencies (code, user_id, organization_id, name, sign, created_at)
        SELECT code, CASE WHEN code IN ('USD', 'CAD', 'EUR') THEN NULL ELSE ? END,
          CASE WHEN code IN ('USD', 'CAD', 'EUR') THEN NULL ELSE organization_id END,
          name, sign, created_at FROM currencies_legacy`).run(owner?.id || null)
      db.exec('DROP TABLE currencies_legacy')
    },
  },
  {
    version: 17,
    apply(db) {
      db.prepare("UPDATE currencies SET user_id = NULL, organization_id = NULL WHERE code IN ('USD', 'CAD', 'EUR')").run()
    },
  },
  {
    version: 18,
    apply(db) {
      db.exec(`DELETE FROM currencies
        WHERE code IN ('USD', 'CAD', 'EUR')
          AND rowid NOT IN (
            SELECT MIN(rowid) FROM currencies WHERE code IN ('USD', 'CAD', 'EUR') GROUP BY code
          )`)
      db.prepare("UPDATE currencies SET user_id = NULL, organization_id = NULL WHERE code IN ('USD', 'CAD', 'EUR')").run()
    },
  },
  {
    version: 19,
    apply(db) {
      // System currencies are one shared catalog. Custom currencies are scoped
      // to the account that created them and may also carry its org scope.
      db.prepare("UPDATE currencies SET user_id = NULL, organization_id = NULL WHERE code IN ('USD', 'CAD', 'EUR')").run()
      db.exec(`DELETE FROM currencies
        WHERE code IN ('USD', 'CAD', 'EUR')
          AND rowid NOT IN (
            SELECT MIN(rowid) FROM currencies WHERE code IN ('USD', 'CAD', 'EUR') GROUP BY code
          )`)
      db.exec("CREATE UNIQUE INDEX IF NOT EXISTS currencies_global_code ON currencies(code) WHERE user_id IS NULL")
      db.exec("CREATE UNIQUE INDEX IF NOT EXISTS currencies_user_code ON currencies(code, user_id) WHERE user_id IS NOT NULL")
    },
  },
  {
    version: 20,
    apply(db) {
      const users = db.prepare('SELECT * FROM users ORDER BY id').all()
      const userIds = new Map(users.map((user) => [user.id, randomUUID()]))
      const memberRows = db.prepare('SELECT * FROM organization_members').all()
      const tokenRows = db.prepare('SELECT * FROM email_verification_tokens').all()
      const currencyRows = db.prepare('SELECT * FROM currencies').all()
      const clientRows = db.prepare('SELECT * FROM clients').all()

      db.pragma('foreign_keys = OFF')
      db.exec('DROP INDEX IF EXISTS currencies_global_code')
      db.exec('DROP INDEX IF EXISTS currencies_user_code')
      db.exec('ALTER TABLE users RENAME TO users_legacy')
      db.exec('ALTER TABLE organization_members RENAME TO organization_members_legacy')
      db.exec('ALTER TABLE email_verification_tokens RENAME TO email_verification_tokens_legacy')
      db.exec('ALTER TABLE currencies RENAME TO currencies_legacy')
      db.exec('ALTER TABLE clients RENAME TO clients_legacy')

      db.exec(`CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        role TEXT NOT NULL DEFAULT 'user',
        email_verified_at TEXT
      )`)
      const insertUser = db.prepare('INSERT INTO users (id, email, password_hash, created_at, role, email_verified_at) VALUES (?, ?, ?, ?, ?, ?)')
      users.forEach((user) => insertUser.run(userIds.get(user.id), user.email, user.password_hash, user.created_at, user.role, user.email_verified_at))

      db.exec(`CREATE TABLE organization_members (
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        membership_role TEXT NOT NULL DEFAULT 'member',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (organization_id, user_id),
        UNIQUE (user_id)
      )`)
      const insertMember = db.prepare('INSERT INTO organization_members (organization_id, user_id, membership_role, created_at) VALUES (?, ?, ?, ?)')
      memberRows.forEach((row) => insertMember.run(row.organization_id, userIds.get(row.user_id), row.membership_role, row.created_at))

      db.exec(`CREATE TABLE email_verification_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      const insertToken = db.prepare('INSERT INTO email_verification_tokens (token_hash, user_id, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, ?)')
      tokenRows.forEach((row) => insertToken.run(row.token_hash, userIds.get(row.user_id), row.expires_at, row.used_at, row.created_at))

      db.exec(`CREATE TABLE currencies (
        code TEXT NOT NULL,
        user_id TEXT REFERENCES users(id),
        organization_id INTEGER REFERENCES organizations(id),
        name TEXT NOT NULL,
        sign TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (code, user_id)
      )`)
      const insertCurrency = db.prepare('INSERT INTO currencies (code, user_id, organization_id, name, sign, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      currencyRows.forEach((row) => insertCurrency.run(row.code, row.user_id == null ? null : userIds.get(row.user_id), row.organization_id, row.name, row.sign, row.created_at))

      db.exec(`CREATE TABLE clients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        company TEXT,
        phone TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        address TEXT DEFAULT '',
        organization_id INTEGER REFERENCES organizations(id),
        created_by_user_id TEXT REFERENCES users(id)
      )`)
      const insertClient = db.prepare('INSERT INTO clients (id, name, email, company, phone, notes, created_at, address, organization_id, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      clientRows.forEach((row) => insertClient.run(row.id, row.name, row.email, row.company, row.phone, row.notes, row.created_at, row.address, row.organization_id, row.created_by_user_id == null ? null : userIds.get(row.created_by_user_id)))

      // Keep the renamed tables as a rollback safety copy. They are no longer
      // referenced by the application; removing them can be done separately
      // after the migrated database has been verified.
      db.exec("CREATE UNIQUE INDEX currencies_global_code ON currencies(code) WHERE user_id IS NULL")
      db.exec("CREATE UNIQUE INDEX currencies_user_code ON currencies(code, user_id) WHERE user_id IS NOT NULL")
      db.pragma('foreign_keys = ON')
    },
  },
  {
    version: 21,
    description: 'Repair UUID foreign keys after client rebuild',
    apply(db) {
      db.exec(`
        ALTER TABLE invoices RENAME TO invoices_legacy_fk;
        ALTER TABLE payments RENAME TO payments_legacy_fk;
        ALTER TABLE recurring_schedules RENAME TO recurring_schedules_legacy_fk;
        CREATE TABLE invoices (
          id TEXT PRIMARY KEY,
          number TEXT NOT NULL UNIQUE,
          client_name TEXT NOT NULL,
          client_email TEXT NOT NULL,
          description TEXT NOT NULL,
          amount REAL NOT NULL,
          currency TEXT NOT NULL DEFAULT 'USD',
          payment_instructions TEXT NOT NULL DEFAULT '',
          due_date TEXT,
          status TEXT NOT NULL DEFAULT 'Draft',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          sent_at TEXT,
          client_id TEXT REFERENCES clients(id),
          schedule_id INTEGER REFERENCES recurring_schedules(id),
          is_past INTEGER NOT NULL DEFAULT 0,
          issue_date TEXT,
          paid_at TEXT,
          organization_id INTEGER REFERENCES organizations(id)
        );
        CREATE TABLE recurring_schedules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id TEXT NOT NULL REFERENCES clients(id),
          business_id INTEGER,
          description TEXT NOT NULL,
          frequency TEXT NOT NULL,
          currency_code TEXT NOT NULL DEFAULT 'USD',
          status TEXT NOT NULL DEFAULT 'active',
          next_run_at TEXT NOT NULL,
          auto_send INTEGER NOT NULL DEFAULT 0,
          source_invoice_id TEXT REFERENCES invoices(id),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          organization_id INTEGER REFERENCES organizations(id)
        );
        CREATE TABLE payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_id TEXT NOT NULL REFERENCES invoices(id),
          client_id TEXT REFERENCES clients(id),
          date TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'Manual',
          method TEXT,
          amount REAL NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          organization_id INTEGER REFERENCES organizations(id)
        );
      `)
      db.exec(`DROP TABLE invoices_legacy_fk; DROP TABLE payments_legacy_fk; DROP TABLE recurring_schedules_legacy_fk;`)
    },
  },
  {
    version: 22,
    description: 'Repair line item foreign key after invoice rebuild',
    apply(db) {
      db.exec(`
        ALTER TABLE line_items RENAME TO line_items_legacy_fk;
        CREATE TABLE line_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
          description TEXT NOT NULL,
          quantity REAL NOT NULL DEFAULT 1,
          unit_price REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        DROP TABLE line_items_legacy_fk;
      `)
    },
  },
  {
    version: 23,
    description: 'Remove empty migration staging tables',
    apply(db) {
      db.exec(`
        DROP TABLE IF EXISTS clients_legacy;
        DROP TABLE IF EXISTS users_legacy;
        DROP TABLE IF EXISTS organization_members_legacy;
        DROP TABLE IF EXISTS email_verification_tokens_legacy;
        DROP TABLE IF EXISTS currencies_legacy;
      `)
    },
  },
  {
    version: 24,
    description: 'Track first login state for users',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(users)').all()
      if (!columns.some(column => column.name === 'last_login_at')) {
        db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT')
      }
    },
  },
  {
    version: 25,
    description: 'Add user suspension state',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(users)').all()
      if (!columns.some(column => column.name === 'suspended_at')) {
        db.exec('ALTER TABLE users ADD COLUMN suspended_at TEXT')
      }
    },
  },
  {
    version: 26,
    description: 'Track whether the platform password policy was configured',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(security_settings)').all()
      if (!columns.some(column => column.name === 'configured_at')) {
        db.exec('ALTER TABLE security_settings ADD COLUMN configured_at TEXT')
      }
    },
  },
  {
    version: 27,
    description: 'Persist authentication sessions across API restarts',
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS auth_sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      db.exec('CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at)')
    },
  },
  {
    version: 28,
    description: 'Add personal ownership to workspace records',
    apply(db) {
      const addUserId = table => {
        const columns = db.prepare(`PRAGMA table_info(${table})`).all()
        if (!columns.some(column => column.name === 'user_id')) db.exec(`ALTER TABLE ${table} ADD COLUMN user_id TEXT REFERENCES users(id)`)
      }
      ;['business_profile', 'clients', 'invoices', 'payments', 'recurring_schedules', 'integrations'].forEach(addUserId)
      const owner = db.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY created_at LIMIT 1").get()
      if (owner) {
        ;['business_profile', 'clients', 'invoices', 'payments', 'recurring_schedules', 'integrations'].forEach(table => {
          db.prepare(`UPDATE ${table} SET user_id = ? WHERE user_id IS NULL AND organization_id IS NULL`).run(owner.id)
        })
      }
      ;['business_profile', 'clients', 'invoices', 'payments', 'recurring_schedules', 'integrations'].forEach(table => db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_user_id ON ${table}(user_id)`))
    },
  },
  {
    version: 29,
    description: 'Allow independent business profiles for users without organizations',
    apply(db) {
      const tableInfo = db.prepare('PRAGMA table_info(business_profile)').all()
      const hasUserId = tableInfo.some(column => column.name === 'user_id')
      if (!hasUserId) db.exec('ALTER TABLE business_profile ADD COLUMN user_id TEXT REFERENCES users(id)')
      db.exec(`CREATE TABLE business_profile_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
        payment_instructions TEXT NOT NULL DEFAULT '', invoice_prefix TEXT NOT NULL DEFAULT 'INV-', invoice_number_padding INTEGER NOT NULL DEFAULT 4,
        invoice_number_format TEXT NOT NULL DEFAULT '{PREFIX}{YYYY}-{NUMBER}', preferred_email_provider TEXT, default_currency TEXT NOT NULL DEFAULT 'USD',
        allow_user_signup INTEGER NOT NULL DEFAULT 0, organization_id INTEGER REFERENCES organizations(id), user_id TEXT REFERENCES users(id)
      )`)
      db.exec(`INSERT INTO business_profile_new (id, name, address, email, phone, payment_instructions, invoice_prefix, invoice_number_padding, invoice_number_format, preferred_email_provider, default_currency, allow_user_signup, organization_id, user_id)
        SELECT id, name, address, email, phone, payment_instructions, invoice_prefix, invoice_number_padding, invoice_number_format, preferred_email_provider, default_currency, allow_user_signup, organization_id, user_id FROM business_profile`)
      db.exec('DROP TABLE business_profile')
      db.exec('ALTER TABLE business_profile_new RENAME TO business_profile')
      db.exec('CREATE INDEX IF NOT EXISTS idx_business_profile_user_id ON business_profile(user_id)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_business_profile_organization_id ON business_profile(organization_id)')
    },
  },
  {
    version: 30,
    description: 'Create personal business profiles for users without organizations',
    apply(db) {
      const usersWithoutOrganizations = db.prepare(`
        SELECT u.id FROM users u
        LEFT JOIN organization_members member ON member.user_id = u.id
        LEFT JOIN business_profile profile ON profile.user_id = u.id AND profile.organization_id IS NULL
        WHERE member.user_id IS NULL AND profile.id IS NULL
      `).all()
      const insertProfile = db.prepare('INSERT INTO business_profile (name, user_id, organization_id) VALUES (?, ?, NULL)')
      usersWithoutOrganizations.forEach(user => insertProfile.run('', user.id))
    },
  },
  {
    version: 31,
    description: 'Normalize integrations as platform-global owner-managed records',
    apply(db) {
      db.exec('UPDATE integrations SET organization_id = NULL, user_id = NULL')
    },
  },
  {
    version: 32,
    description: 'Add guest analytics, business logos, and email template storage',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(business_profile)').all()
      if (!columns.some(column => column.name === 'logo_data_url')) db.exec('ALTER TABLE business_profile ADD COLUMN logo_data_url TEXT NOT NULL DEFAULT \'\'')
      db.exec(`CREATE TABLE IF NOT EXISTS guest_analytics (
        id TEXT PRIMARY KEY,
        account_key TEXT NOT NULL DEFAULT 'guest',
        session_id TEXT NOT NULL,
        event TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      db.exec('CREATE INDEX IF NOT EXISTS idx_guest_analytics_session ON guest_analytics(session_id)')
      db.exec(`CREATE TABLE IF NOT EXISTS email_templates (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        template_key TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, template_key)
      )`)
      db.exec(`CREATE TABLE IF NOT EXISTS platform_email_templates (
        id TEXT PRIMARY KEY,
        template_key TEXT NOT NULL UNIQUE,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      const insertPlatformTemplate = db.prepare('INSERT OR IGNORE INTO platform_email_templates (id, template_key, subject, body) VALUES (?, ?, ?, ?)')
      insertPlatformTemplate.run(crypto.randomUUID(), 'invoice', '{{invoice_number}} from {{business_name}}', 'Hi {{client}}, invoice {{invoice_number}} for {{amount}} is due {{due_date}}.')
      insertPlatformTemplate.run(crypto.randomUUID(), 'password_reset', 'Reset your Kowope password', 'Use this link to reset your password: {{reset_link}}')
      insertPlatformTemplate.run(crypto.randomUUID(), 'email_verification', 'Verify your Kowope email', 'Verify your email using this link: {{verification_link}}')
    },
  },
  {
    version: 33,
    description: 'Allow business logos to be explicitly removed',
    apply(db) {
      db.exec('PRAGMA foreign_keys = OFF')
      db.exec('ALTER TABLE business_profile RENAME TO business_profile_legacy')
      db.exec(`CREATE TABLE business_profile (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
        payment_instructions TEXT NOT NULL DEFAULT '', invoice_prefix TEXT NOT NULL DEFAULT 'INV-', invoice_number_padding INTEGER NOT NULL DEFAULT 4,
        invoice_number_format TEXT NOT NULL DEFAULT '{PREFIX}{YYYY}-{NUMBER}', preferred_email_provider TEXT, default_currency TEXT NOT NULL DEFAULT 'USD',
        allow_user_signup INTEGER NOT NULL DEFAULT 0, organization_id INTEGER REFERENCES organizations(id), user_id TEXT REFERENCES users(id),
        logo_data_url TEXT DEFAULT NULL
      )`)
      db.exec(`INSERT INTO business_profile (id, name, address, email, phone, payment_instructions, invoice_prefix, invoice_number_padding, invoice_number_format, preferred_email_provider, default_currency, allow_user_signup, organization_id, user_id, logo_data_url)
        SELECT id, name, address, email, phone, payment_instructions, invoice_prefix, invoice_number_padding, invoice_number_format, preferred_email_provider, default_currency, allow_user_signup, organization_id, user_id, NULLIF(logo_data_url, '')
        FROM business_profile_legacy`)
      db.exec('DROP TABLE business_profile_legacy')
      db.exec('CREATE INDEX IF NOT EXISTS idx_business_profile_user_id ON business_profile(user_id)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_business_profile_organization_id ON business_profile(organization_id)')
      db.exec('PRAGMA foreign_keys = ON')
    },
  },
  {
    version: 34,
    description: 'Associate invoices and recurring schedules with their own business profile and allocate business sequences',
    apply(db) {
      const ensureColumn = (table, column) => {
        const existingColumns = db.prepare(`PRAGMA table_info(${table})`).all()
        if (!existingColumns.some(item => item.name === column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER REFERENCES business_profile(id)`)
        }
      }
      ensureColumn('invoices', 'business_profile_id')
      ensureColumn('recurring_schedules', 'business_profile_id')
      db.exec(`CREATE TABLE IF NOT EXISTS invoice_sequences (
        business_profile_id INTEGER PRIMARY KEY REFERENCES business_profile(id) ON DELETE CASCADE,
        next_value INTEGER NOT NULL DEFAULT 1 CHECK (next_value >= 1)
      )`)

      // Associate historical records ONLY if precisely one business is eligible.
      // Never guess when an organization owns multiple profiles.
      const profiles = db.prepare('SELECT id, organization_id, user_id FROM business_profile').all()
      const findUnambiguousProfile = row => {
        const matches = profiles.filter(profile =>
          (row.organization_id != null && profile.organization_id === row.organization_id) ||
          (profile.organization_id == null && row.user_id != null && profile.user_id === row.user_id)
        )
        return matches.length === 1 ? matches[0].id : null
      }
      const linkRecord = table => {
        const rows = db.prepare(`SELECT id, organization_id, user_id FROM ${table} WHERE business_profile_id IS NULL`).all()
        const update = db.prepare(`UPDATE ${table} SET business_profile_id = ? WHERE id = ? AND business_profile_id IS NULL`)
        for (const row of rows) {
          const profileId = findUnambiguousProfile(row)
          if (profileId != null) update.run(profileId, row.id)
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_business_profile_id ON ${table}(business_profile_id)`)
      }
      linkRecord('invoices')
      linkRecord('recurring_schedules')

      const seed = db.prepare(`INSERT OR IGNORE INTO invoice_sequences (business_profile_id, next_value)
        VALUES (?, ?)`)
      for (const profile of profiles) {
        const count = db.prepare('SELECT COUNT(*) AS count FROM invoices WHERE business_profile_id = ?').get(profile.id).count
        seed.run(profile.id, count + 1)
      }
    },
  },
  {
    version: 35,
    description: 'Add an optional end date for finite recurring invoice schedules',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(recurring_schedules)').all()
      if (!columns.some(column => column.name === 'end_at')) {
        db.exec('ALTER TABLE recurring_schedules ADD COLUMN end_at TEXT')
      }
    },
  },
  {
    version: 36,
    description: 'Align payment ownership with the scope of each linked invoice',
    apply(db) {
      db.exec(`UPDATE payments
        SET organization_id = (SELECT organization_id FROM invoices WHERE invoices.id = payments.invoice_id),
            user_id = (SELECT user_id FROM invoices WHERE invoices.id = payments.invoice_id)
        WHERE EXISTS (SELECT 1 FROM invoices WHERE invoices.id = payments.invoice_id)`)
    },
  },
  {
    version: 37,
    description: 'Scope invoice numbers to their issuing business profile',
    requiresForeignKeysDisabled: true,
    apply(db) {
      // SQLite cannot remove a column-level UNIQUE constraint in place. Rebuild
      // the invoice family while preserving every row and foreign-key value.
      db.exec(`
        ALTER TABLE invoices RENAME TO invoices_legacy_invoice_number_scope;
        ALTER TABLE payments RENAME TO payments_legacy_invoice_number_scope;
        ALTER TABLE recurring_schedules RENAME TO recurring_schedules_legacy_invoice_number_scope;
        ALTER TABLE line_items RENAME TO line_items_legacy_invoice_number_scope;

        CREATE TABLE invoices (
          id TEXT PRIMARY KEY,
          number TEXT NOT NULL,
          client_name TEXT NOT NULL,
          client_email TEXT NOT NULL,
          description TEXT NOT NULL,
          amount REAL NOT NULL,
          currency TEXT NOT NULL DEFAULT 'USD',
          payment_instructions TEXT NOT NULL DEFAULT '',
          due_date TEXT,
          status TEXT NOT NULL DEFAULT 'Draft',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          sent_at TEXT,
          client_id TEXT REFERENCES clients(id),
          schedule_id INTEGER REFERENCES recurring_schedules(id),
          is_past INTEGER NOT NULL DEFAULT 0,
          issue_date TEXT,
          paid_at TEXT,
          organization_id INTEGER REFERENCES organizations(id),
          user_id TEXT REFERENCES users(id),
          business_profile_id INTEGER REFERENCES business_profile(id)
        );
        CREATE TABLE recurring_schedules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id TEXT NOT NULL REFERENCES clients(id),
          business_id INTEGER,
          description TEXT NOT NULL,
          frequency TEXT NOT NULL,
          currency_code TEXT NOT NULL DEFAULT 'USD',
          status TEXT NOT NULL DEFAULT 'active',
          next_run_at TEXT NOT NULL,
          end_at TEXT,
          auto_send INTEGER NOT NULL DEFAULT 0,
          source_invoice_id TEXT REFERENCES invoices(id),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          organization_id INTEGER REFERENCES organizations(id),
          user_id TEXT REFERENCES users(id),
          business_profile_id INTEGER REFERENCES business_profile(id)
        );
        CREATE TABLE payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_id TEXT NOT NULL REFERENCES invoices(id),
          client_id TEXT REFERENCES clients(id),
          date TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'Manual',
          method TEXT,
          amount REAL NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          organization_id INTEGER REFERENCES organizations(id),
          user_id TEXT REFERENCES users(id)
        );
        CREATE TABLE line_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
          description TEXT NOT NULL,
          quantity REAL NOT NULL DEFAULT 1,
          unit_price REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        INSERT INTO recurring_schedules (id, client_id, business_id, description, frequency, currency_code, status, next_run_at, end_at, auto_send, source_invoice_id, created_at, organization_id, user_id, business_profile_id)
          SELECT id, client_id, business_id, description, frequency, currency_code, status, next_run_at, end_at, auto_send, source_invoice_id, created_at, organization_id, user_id, business_profile_id FROM recurring_schedules_legacy_invoice_number_scope;
        INSERT INTO invoices (id, number, client_name, client_email, description, amount, currency, payment_instructions, due_date, status, created_at, sent_at, client_id, schedule_id, is_past, issue_date, paid_at, organization_id, user_id, business_profile_id)
          SELECT id, number, client_name, client_email, description, amount, currency, payment_instructions, due_date, status, created_at, sent_at, client_id, schedule_id, is_past, issue_date, paid_at, organization_id, user_id, business_profile_id FROM invoices_legacy_invoice_number_scope;
        INSERT INTO payments (id, invoice_id, client_id, date, source, method, amount, created_at, organization_id, user_id)
          SELECT id, invoice_id, client_id, date, source, method, amount, created_at, organization_id, user_id FROM payments_legacy_invoice_number_scope;
        INSERT INTO line_items (id, invoice_id, description, quantity, unit_price, created_at)
          SELECT id, invoice_id, description, quantity, unit_price, created_at FROM line_items_legacy_invoice_number_scope;

        DROP TABLE invoices_legacy_invoice_number_scope;
        DROP TABLE payments_legacy_invoice_number_scope;
        DROP TABLE recurring_schedules_legacy_invoice_number_scope;
        DROP TABLE line_items_legacy_invoice_number_scope;

        CREATE UNIQUE INDEX idx_invoices_business_number ON invoices(business_profile_id, number) WHERE business_profile_id IS NOT NULL;
        CREATE UNIQUE INDEX idx_invoices_legacy_number ON invoices(number) WHERE business_profile_id IS NULL;
        CREATE INDEX idx_invoices_business_profile_id ON invoices(business_profile_id);
        CREATE INDEX idx_invoices_schedule_run ON invoices(schedule_id, issue_date) WHERE schedule_id IS NOT NULL AND issue_date IS NOT NULL;
        CREATE INDEX idx_payments_user_id ON payments(user_id);
        CREATE INDEX idx_recurring_schedules_user_id ON recurring_schedules(user_id);
      `)
    },
  },
  {
    version: 38,
    description: 'Persist invoice discount value and type',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(invoices)').all()
      if (!columns.some(column => column.name === 'discount_value')) {
        db.exec('ALTER TABLE invoices ADD COLUMN discount_value REAL NOT NULL DEFAULT 0')
      }
      if (!columns.some(column => column.name === 'discount_type')) {
        db.exec("ALTER TABLE invoices ADD COLUMN discount_type TEXT NOT NULL DEFAULT '%'")
      }
    },
  },
  {
    version: 39,
    description: 'Persist invoice financial snapshots and backfill known discounts',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(invoices)').all()
      const addColumnIfMissing = (name, definition) => {
        if (!columns.some(column => column.name === name)) db.exec(`ALTER TABLE invoices ADD COLUMN ${name} ${definition}`)
      }
      addColumnIfMissing('subtotal_amount', 'REAL')
      addColumnIfMissing('discount_amount', 'REAL')
      addColumnIfMissing('tax_name', 'TEXT')
      addColumnIfMissing('tax_rate', 'REAL')
      addColumnIfMissing('tax_amount', 'REAL')
      db.exec(`
        UPDATE invoices
        SET subtotal_amount = COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount),
            discount_amount = CASE
              WHEN COALESCE(discount_value, 0) > 0 THEN MIN(
                COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount),
                CASE WHEN discount_type = '%' THEN COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount) * discount_value / 100 ELSE discount_value END
              )
              WHEN amount < COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount) THEN COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount) - amount
              ELSE 0
            END,
            discount_value = CASE
              WHEN COALESCE(discount_value, 0) > 0 THEN discount_value
              WHEN amount < COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount) THEN COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount) - amount
              ELSE 0
            END,
            discount_type = CASE
              WHEN COALESCE(discount_value, 0) > 0 THEN discount_type
              WHEN amount < COALESCE((SELECT SUM(quantity * unit_price) FROM line_items WHERE line_items.invoice_id = invoices.id), amount) THEN '$'
              ELSE '%'
            END,
            tax_name = COALESCE(NULLIF(tax_name, ''), 'Tax'),
            tax_rate = COALESCE(tax_rate, 0),
            tax_amount = COALESCE(tax_amount, 0)
        WHERE subtotal_amount IS NULL
      `)
    },
  },
  {
    version: 40,
    description: 'Add per-invoice payment reminder settings and delivery tracking',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(invoices)').all()
      const addColumnIfMissing = (name, definition) => {
        if (!columns.some(column => column.name === name)) db.exec(`ALTER TABLE invoices ADD COLUMN ${name} ${definition}`)
      }
      addColumnIfMissing('reminder_enabled', 'INTEGER NOT NULL DEFAULT 0 CHECK (reminder_enabled IN (0, 1))')
      addColumnIfMissing('reminder_days_before_due', 'INTEGER NOT NULL DEFAULT 3 CHECK (reminder_days_before_due BETWEEN 0 AND 90)')
      addColumnIfMissing('reminder_repeat_every_days', 'INTEGER NOT NULL DEFAULT 7 CHECK (reminder_repeat_every_days BETWEEN 1 AND 365)')
      db.exec(`CREATE TABLE IF NOT EXISTS invoice_reminder_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sent_on TEXT NOT NULL,
        sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(invoice_id, sent_on)
      )`)
      db.exec('CREATE INDEX IF NOT EXISTS idx_invoice_reminder_deliveries_invoice ON invoice_reminder_deliveries(invoice_id, sent_at DESC)')
      const insertPlatformTemplate = db.prepare('INSERT OR IGNORE INTO platform_email_templates (id, template_key, subject, body) VALUES (?, ?, ?, ?)')
      insertPlatformTemplate.run(crypto.randomUUID(), 'invoice_payment_reminder', 'Reminder: {{invoice_number}} from {{business_name}} is due {{due_date}}', 'Hi {{client}}, this is a reminder that invoice {{invoice_number}} for {{amount}} is due {{due_date}}.')
      const users = db.prepare('SELECT id FROM users').all()
      const platformTemplates = db.prepare(`SELECT template_key, subject, body FROM platform_email_templates
        WHERE template_key IN (?, ?)`).all('invoice', 'invoice_payment_reminder')
      const insertUserTemplate = db.prepare(`INSERT OR IGNORE INTO email_templates
        (id, user_id, template_key, subject, body, updated_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
      for (const user of users) {
        for (const template of platformTemplates) {
          insertUserTemplate.run(crypto.randomUUID(), user.id, template.template_key, template.subject, template.body)
        }
      }
    },
  },
  {
    version: 41,
    description: 'Backfill complete platform email template defaults',
    apply(db) {
      const insertPlatformTemplate = db.prepare('INSERT OR IGNORE INTO platform_email_templates (id, template_key, subject, body) VALUES (?, ?, ?, ?)')
      const templates = [
        ['invoice', 'Invoice {{invoice_number}} from {{business_name}} – Due {{due_date}}', 'Hello {{client}},\n\nPlease find attached invoice {{invoice_number}} from {{business_name}} for {{amount}}, which is due on {{due_date}}.\n\nPlease let us know if you have any questions or require any additional information to process this payment.\n\nBest regards,\n{{business_name}}'],
        ['invoice_payment_reminder', 'Payment Reminder: Invoice {{invoice_number}} from {{business_name}} – Due {{due_date}}', 'Hello {{client}},\n\nThis is a friendly reminder that invoice {{invoice_number}} from {{business_name}} for {{amount}} is due on {{due_date}}.\n\nFor your convenience, a copy of the invoice is attached. If payment has already been scheduled or submitted, please disregard this message. Otherwise, please let us know if you need any additional details to process it on time.\n\nBest regards,\n{{business_name}}'],
        ['password_reset', 'Reset your Kowope password', 'Hello,\n\nWe received a request to reset the password for your Kowope account. Click the link below to choose a new password:\n\n{{reset_link}}\n\nIf you did not request a password reset, no action is needed and your password will remain unchanged.\n\nBest regards,\nThe Kowope Team'],
        ['email_verification', 'Verify your Kowope email', 'Hello,\n\nWelcome to Kowope! Please verify your email address to activate your account by clicking the link below:\n\n{{verification_link}}\n\nIf you did not create a Kowope account, you can safely ignore this email.\n\nBest regards,\nThe Kowope Team'],
      ]
      for (const [templateKey, subject, body] of templates) {
        insertPlatformTemplate.run(crypto.randomUUID(), templateKey, subject, body)
      }
      const updateDefaultTemplate = db.prepare(`UPDATE platform_email_templates
        SET subject = ?, body = ? WHERE template_key = ? AND subject = ? AND body = ?`)
      updateDefaultTemplate.run(
        templates[0][1], templates[0][2], 'invoice',
        '{{invoice_number}} from {{business_name}}',
        'Hi {{client}}, invoice {{invoice_number}} for {{amount}} is due {{due_date}}.',
      )
      updateDefaultTemplate.run(
        templates[1][1], templates[1][2], 'invoice_payment_reminder',
        'Reminder: {{invoice_number}} from {{business_name}} is due {{due_date}}',
        'Hi {{client}}, this is a reminder that invoice {{invoice_number}} for {{amount}} is due {{due_date}}.',
      )
      updateDefaultTemplate.run(
        templates[2][1], templates[2][2], 'password_reset',
        'Reset your Kowope password',
        'Use this link to reset your password: {{reset_link}}',
      )
      updateDefaultTemplate.run(
        templates[3][1], templates[3][2], 'email_verification',
        'Verify your Kowope email',
        'Verify your email using this link: {{verification_link}}',
      )

      const users = db.prepare('SELECT id FROM users').all()
      const platformTemplates = db.prepare(`SELECT template_key, subject, body FROM platform_email_templates
        WHERE template_key IN (?, ?)`).all('invoice', 'invoice_payment_reminder')
      const insertUserTemplate = db.prepare(`INSERT OR IGNORE INTO email_templates
        (id, user_id, template_key, subject, body, updated_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
      for (const user of users) {
        for (const template of platformTemplates) {
          insertUserTemplate.run(crypto.randomUUID(), user.id, template.template_key, template.subject, template.body)
        }
      }
    },
  },
  {
    version: 42,
    description: 'Preserve voided invoices and link corrected replacements',
    apply(db) {
      const columns = db.prepare('PRAGMA table_info(invoices)').all()
      const addColumnIfMissing = (name, definition) => {
        if (!columns.some(column => column.name === name)) db.exec(`ALTER TABLE invoices ADD COLUMN ${name} ${definition}`)
      }
      addColumnIfMissing('voided_at', 'TEXT')
      addColumnIfMissing('voided_by_user_id', 'TEXT REFERENCES users(id)')
      addColumnIfMissing('void_reason', "TEXT NOT NULL DEFAULT ''")
      addColumnIfMissing('replaces_invoice_id', 'TEXT REFERENCES invoices(id)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_invoices_replaces_invoice_id ON invoices(replaces_invoice_id)')
      db.prepare('INSERT OR IGNORE INTO platform_email_templates (id, template_key, subject, body) VALUES (?, ?, ?, ?)').run(
        crypto.randomUUID(), 'invoice_voided',
        'Correction: Invoice {{invoice_number}} replaces {{voided_invoice_number}}',
        'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nAttached is corrected invoice {{invoice_number}} for {{amount}}, due on {{due_date}}.\n\nBest regards,\n{{business_name}}',
      )
      const users = db.prepare('SELECT id FROM users').all()
      const template = db.prepare('SELECT template_key, subject, body FROM platform_email_templates WHERE template_key = ?').get('invoice_voided')
      if (template) {
        const insertUserTemplate = db.prepare(`INSERT OR IGNORE INTO email_templates
          (id, user_id, template_key, subject, body, updated_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
        for (const user of users) insertUserTemplate.run(crypto.randomUUID(), user.id, template.template_key, template.subject, template.body)
      }
    },
  },
  {
    version: 43,
    description: 'Separate permanent void notices from corrected invoice replacements',
    apply(db) {
      const voidedSubject = 'Invoice {{invoice_number}} from {{business_name}} has been voided'
      const voidedBody = 'Hello {{client}},\n\nPlease disregard invoice {{invoice_number}} from {{business_name}}. It has been voided and is no longer payable.\n\nReason: {{void_reason}}\n\nBest regards,\n{{business_name}}'
      const replacementSubject = 'Corrected Invoice {{invoice_number}} from {{business_name}} (Replaces {{voided_invoice_number}})'
      const replacementBody = 'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nPlease find attached the corrected invoice {{invoice_number}} from {{business_name}} for {{amount}}, due on {{due_date}}. Please let us know if you need any additional details to update your records.\n\nBest regards,\n{{business_name}}'
      const priorCorrectionSubject = replacementSubject
      const priorCorrectionBody = replacementBody
      const legacyCorrectionSubject = 'Correction: Invoice {{invoice_number}} replaces {{voided_invoice_number}}'
      const legacyCorrectionBody = 'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nAttached is corrected invoice {{invoice_number}} for {{amount}}, due on {{due_date}}.\n\nBest regards,\n{{business_name}}'
      const insertPlatformTemplate = db.prepare('INSERT OR IGNORE INTO platform_email_templates (id, template_key, subject, body) VALUES (?, ?, ?, ?)')
      insertPlatformTemplate.run(crypto.randomUUID(), 'invoice_replacement', replacementSubject, replacementBody)
      db.prepare(`UPDATE platform_email_templates SET subject = ?, body = ?
        WHERE template_key = ? AND subject = ? AND body = ?`)
        .run(voidedSubject, voidedBody, 'invoice_voided', priorCorrectionSubject, priorCorrectionBody)
      db.prepare(`UPDATE platform_email_templates SET subject = ?, body = ?
        WHERE template_key = ? AND subject = ? AND body = ?`)
        .run(voidedSubject, voidedBody, 'invoice_voided', legacyCorrectionSubject, legacyCorrectionBody)
      const users = db.prepare('SELECT id FROM users').all()
      const replacementTemplate = db.prepare('SELECT template_key, subject, body FROM platform_email_templates WHERE template_key = ?').get('invoice_replacement')
      const insertUserTemplate = db.prepare(`INSERT OR IGNORE INTO email_templates
        (id, user_id, template_key, subject, body, updated_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
      if (replacementTemplate) {
        for (const user of users) insertUserTemplate.run(crypto.randomUUID(), user.id, replacementTemplate.template_key, replacementTemplate.subject, replacementTemplate.body)
      }
      db.prepare(`UPDATE email_templates SET subject = ?, body = ?, updated_at = CURRENT_TIMESTAMP
        WHERE template_key = ? AND subject = ? AND body = ?`)
        .run(voidedSubject, voidedBody, 'invoice_voided', priorCorrectionSubject, priorCorrectionBody)
      db.prepare(`UPDATE email_templates SET subject = ?, body = ?, updated_at = CURRENT_TIMESTAMP
        WHERE template_key = ? AND subject = ? AND body = ?`)
        .run(voidedSubject, voidedBody, 'invoice_voided', legacyCorrectionSubject, legacyCorrectionBody)
    },
  },
  {
    version: 44,
    description: 'Add platform and per-user business profile limits',
    apply(db) {
      const securityColumns = db.prepare('PRAGMA table_info(security_settings)').all()
      if (!securityColumns.some(column => column.name === 'max_business_profiles_per_user')) {
        db.exec('ALTER TABLE security_settings ADD COLUMN max_business_profiles_per_user INTEGER NOT NULL DEFAULT 3')
      }
      const userColumns = db.prepare('PRAGMA table_info(users)').all()
      if (!userColumns.some(column => column.name === 'max_business_profiles_override')) {
        db.exec('ALTER TABLE users ADD COLUMN max_business_profiles_override INTEGER')
      }
      db.exec("UPDATE security_settings SET max_business_profiles_per_user = 3 WHERE max_business_profiles_per_user IS NULL OR max_business_profiles_per_user < 1")
    },
  },
  {
    version: 45,
    description: 'Backfill source invoice schedule links',
    apply(db) {
      db.exec(`UPDATE invoices
        SET schedule_id = (
          SELECT id FROM recurring_schedules
          WHERE source_invoice_id = invoices.id
          ORDER BY id DESC
          LIMIT 1
        )
        WHERE schedule_id IS NULL
          AND EXISTS (
            SELECT 1 FROM recurring_schedules
            WHERE source_invoice_id = invoices.id
          )`)
    },
  },
  {
    version: 46,
    description: 'Add account-scoped onboarding preferences and progress',
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS onboarding_preferences (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        eligible INTEGER NOT NULL DEFAULT 0,
        proactive_enabled INTEGER NOT NULL DEFAULT 1
      )`)
      db.exec(`CREATE TABLE IF NOT EXISTS onboarding_context (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        context_key TEXT NOT NULL,
        checklist_dismissed INTEGER NOT NULL DEFAULT 0,
        checklist_collapsed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, context_key)
      )`)
      db.exec(`CREATE TABLE IF NOT EXISTS onboarding_progress (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        context_key TEXT NOT NULL,
        tour_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        status TEXT NOT NULL,
        current_step INTEGER NOT NULL DEFAULT 0,
        finished_at TEXT,
        PRIMARY KEY (user_id, context_key, tour_id)
      )`)
    },
  },
  {
    version: 47,
    description: 'Add platform guided tour controls',
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS onboarding_platform_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1), enabled INTEGER NOT NULL DEFAULT 1,
        first_login INTEGER NOT NULL DEFAULT 1, first_invoice INTEGER NOT NULL DEFAULT 1,
        first_payment INTEGER NOT NULL DEFAULT 1, recurring INTEGER NOT NULL DEFAULT 1,
        multi_currency INTEGER NOT NULL DEFAULT 1
      )`)
      db.exec('INSERT INTO onboarding_platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING')
    },
  },

]

export function runMigrations(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
  const hasMigration = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?')
  const recordMigration = db.prepare('INSERT INTO schema_migrations (version) VALUES (?)')
  for (const migration of migrations) {
    if (hasMigration.get(migration.version)) continue
    // Application migrations are data-preserving by policy. Legacy-table
    // cleanup is allowed, but a new migration must not silently purge a live
    // application table. Rebuilds must copy rows into the replacement table.
    const migrationSource = migration.apply.toString()
    const destructiveLiveTable = /(?:DELETE\s+FROM|DROP\s+TABLE(?:\s+IF\s+EXISTS)?)\s+(?!\w*legacy\b)(users|business_profile|clients|invoices|line_items|payments|recurring_schedules|integrations|currencies|organizations|organization_members)\b/i
    if (destructiveLiveTable.test(migrationSource)) {
      throw new Error(`Migration ${migration.version} contains a destructive operation on live data. Create a preserving migration instead.`)
    }
    if (migration.requiresForeignKeysDisabled) {
      // PRAGMA foreign_keys is a no-op inside a SQLite transaction. Disable it
      // before entering the preserving rebuild transaction, then restore it
      // immediately after the schema and migration record commit together.
      db.pragma('foreign_keys = OFF')
      try {
        db.transaction(() => { migration.apply(db); recordMigration.run(migration.version) })()
      } finally {
        db.pragma('foreign_keys = ON')
      }
    } else {
      db.transaction(() => { migration.apply(db); recordMigration.run(migration.version) })()
    }
    console.log(`Applied database migration ${migration.version}`)
  }
}
