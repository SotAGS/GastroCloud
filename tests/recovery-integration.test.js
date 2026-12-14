const test = require('node:test');
const assert = require('node:assert/strict');

test('migraciones y recuperación funcionan con PostgreSQL', {
  skip: process.env.RECOVERY_INTEGRATION_TEST !== '1',
}, async () => {
  assert.match(process.env.DB_NAME || '', /^gastrocloud_recovery_test_[0-9]+$/);
  const fs = require('node:fs');
  const path = require('node:path');
  const { Client } = require('pg');
  const nodemailer = require('nodemailer');
  const { env } = require('../dist/config/env.config');
  const { sequelize, connectDatabase } = require('../dist/config/database.config');
  const { sessionStore } = require('../dist/config/session.config');
  const { createApp } = require('../dist/app');
  const { BootstrapSecurityService } = require('../dist/services/bootstrap-security.service');
  const { Company, Local, Category, Product, User, Role, Stock } = require('../dist/models');
  const { CatalogService } = require('../dist/services/catalog.service');
  const { ProductRepository } = require('../dist/repositories/product.repository');
  const originalTransport = nodemailer.createTransport;
  const mail = [];
  let server;
  let client;
  try {
    await sequelize.authenticate();
    const [tables] = await sequelize.query(
      "SELECT count(*) AS total FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
    );
    assert.equal(Number(tables[0].total), 0, 'La base de integración debe estar vacía');
    await connectDatabase();
    await sessionStore.sync();
    client = new Client({
      host: env.db.host, port: env.db.port, database: env.db.database,
      user: env.db.username, password: env.db.password,
    });
    await client.connect();

    await client.query('DROP INDEX product_company_sku_uq; DROP INDEX product_company_name_normalized_uq');
    await client.query('CREATE UNIQUE INDEX product_local_sku_uq ON product (local_id, sku)');
    await client.query('CREATE UNIQUE INDEX product_local_name_normalized_uq ON product (local_id, name_normalized)');
    const company = await Company.create({ name: 'Empresa', slug: 'migration-test', isActive: true });
    const branchA = await Local.create({ name: 'A', companyId: company.id, isActive: true });
    const branchB = await Local.create({ name: 'B', companyId: company.id, isActive: true });
    const categoryA = await Category.create({ name: 'Bebidas', nameNormalized: 'bebidas', companyId: company.id, localId: branchA.id });
    const categoryB = await Category.create({ name: 'Bebidas', nameNormalized: 'bebidas', companyId: company.id, localId: branchB.id });
    const productA = await Product.create({ name: 'Cafe', nameNormalized: 'cafe', sku: 'A', unit: 'unidad', companyId: company.id, localId: branchA.id, categoryId: categoryA.id });
    const productB = await Product.create({ name: 'Cafe', nameNormalized: 'cafe', sku: 'B', unit: 'unidad', companyId: company.id, localId: branchB.id, categoryId: categoryB.id });
    const migration = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'migrations', '005_shared_products.sql'), 'utf8');
    await assert.rejects(client.query(migration), /duplicados/);
    await client.query('ROLLBACK');
    assert.equal(await Product.count(), 2);
    await productB.update({ name: 'Te', nameNormalized: 'te' });
    await client.query(migration);
    await client.query(migration);
    await assert.rejects(Product.create({ name: 'Cafe', nameNormalized: 'cafe', sku: 'C', unit: 'unidad', companyId: company.id, localId: branchB.id, categoryId: categoryB.id }));
    await assert.rejects(Product.create({ name: 'Otro', nameNormalized: 'otro', sku: 'A', unit: 'unidad', companyId: company.id, localId: branchB.id, categoryId: categoryB.id }));
    assert.ok(await Product.findByPk(productA.id));
    await BootstrapSecurityService.ensureBaseSecurityData();
    const adminRole = await Role.findOne({ where: { name: 'ADMIN', companyId: null } });
    const manager = await User.create({
      roleId: adminRole.id, companyId: company.id, localId: branchB.id, fullName: 'Gerente',
      username: 'manager-test', email: 'manager@example.test', passwordHash: 'test', isActive: true,
    });
    const actor = { id: manager.id, companyId: company.id, localId: branchB.id, role: 'GERENTE', companyWideAccess: true };
    const catalog = new CatalogService();
    assert.ok((await catalog.listProducts(actor)).some((product) => product.id === productA.id));
    await catalog.updateProduct(actor, productA.id, {
      localId: branchB.id, categoryId: categoryA.id, name: 'Cafe', sku: 'A', unit: 'unidad',
      salePrice: 25, initialQuantity: 0, currentQuantity: 3,
    });
    assert.equal(Number((await Stock.findOne({ where: { productId: productA.id, localId: branchB.id } })).currentQuantity), 3);
    assert.ok((await new ProductRepository().listAvailableForSale(company.id, branchB.id)).some((product) => product.id === productA.id));

    await client.query('ALTER TABLE "user" DROP COLUMN recovery_email, DROP COLUMN reset_token_hash, DROP COLUMN reset_expires_at, DROP COLUMN reset_requested_at, DROP COLUMN auth_version');
    const recoveryMigration = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'migrations', '006_password_recovery.sql'), 'utf8');
    await client.query(recoveryMigration);
    await client.query(recoveryMigration);
    await manager.reload();
    assert.equal(manager.recoveryEmail, null);
    assert.equal(manager.authVersion, 0);

    Object.assign(env.recovery, {
      baseUrl: 'http://localhost:3000', host: 'smtp.example.test', port: 587,
      user: 'test', password: 'test', from: 'noreply@example.test',
    });
    nodemailer.createTransport = () => ({
      async sendMail(message) { mail.push(message); },
      close() {},
    });
    server = createApp().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let cookie = '';
    async function request(url, body, useCookie = true) {
      const headers = { origin: 'http://localhost:3000' };
      if (useCookie && cookie) headers.cookie = cookie;
      if (body) headers['content-type'] = 'application/x-www-form-urlencoded';
      const response = await fetch(base + url, {
        method: body ? 'POST' : 'GET', headers, body: body && new URLSearchParams(body), redirect: 'manual',
      });
      if (useCookie && response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return response;
    }

    let response = await request('/auth/register', {
      companyName: 'Restaurante', localName: 'Sucursal', email: 'primary@example.test',
      recoveryEmail: 'backup@example.test', password: 'clave-anterior',
    });
    assert.equal(response.status, 302);
    assert.ok(cookie);
    const registered = await User.findOne({ where: { email: 'primary@example.test' } });
    assert.equal(registered.recoveryEmail, 'backup@example.test');
    await registered.update({ recoveryEmail: null });
    const update = {
      _method: 'PUT', fullName: registered.fullName, username: registered.username,
      email: registered.email, recoveryEmail: 'backup@example.test', roleId: registered.roleId,
      localId: registered.localId, isActive: 'on',
    };
    response = await fetch(base + '/seguridad/usuarios/' + registered.id, {
      method: 'POST', headers: { cookie, origin: 'https://other.example.test', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(update), redirect: 'manual',
    });
    assert.equal(response.status, 403);
    response = await request('/seguridad/usuarios/' + registered.id, update);
    assert.equal(response.status, 302);
    await registered.reload();
    assert.equal(registered.recoveryEmail, 'backup@example.test');
    const employeeRole = await Role.findOne({ where: { companyId: registered.companyId, name: 'EMPLEADO' } });
    response = await request('/seguridad/usuarios', {
      fullName: 'Empleado', username: 'test-employee', email: 'employee@example.test',
      recoveryEmail: 'employee-backup@example.test', password: 'clave-inicial',
      roleId: employeeRole.id, localId: registered.localId, isActive: 'on',
    });
    assert.equal(response.status, 302);
    assert.equal((await User.findOne({ where: { username: 'test-employee' } })).recoveryEmail, 'employee-backup@example.test');
    response = await request('/auth/recuperar', { email: 'primary@example.test', recoveryEmail: 'backup@example.test' }, false);
    assert.equal(response.status, 200);
    const genericMessage = await response.text();
    assert.equal(mail[0].to, 'backup@example.test');
    const token = mail[0].text.match(/#([a-f0-9]{64})/)[1];
    assert.doesNotMatch(genericMessage, /backup@example\.test/);
    response = await request('/auth/recuperar', { email: 'unknown@example.test', recoveryEmail: 'backup@example.test' }, false);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), genericMessage);
    const account = await User.findOne({ where: { email: 'primary@example.test' } });
    assert.notEqual(account.resetTokenHash, token);
    const remaining = account.resetExpiresAt.getTime() - Date.now();
    assert.ok(remaining > 29 * 60 * 1000 && remaining <= 30 * 60 * 1000);
    for (let i = 0; i < 8; i++) {
      response = await request('/auth/recuperar', { email: 'unknown@example.test', recoveryEmail: 'backup@example.test' }, false);
      assert.equal(response.status, 200);
    }
    response = await request('/auth/recuperar', { email: 'unknown@example.test', recoveryEmail: 'backup@example.test' }, false);
    assert.equal(response.status, 429);
    response = await request('/auth/restablecer', { token, password: 'clave-nueva', confirmPassword: 'clave-nueva' }, false);
    assert.equal(response.status, 302);
    response = await request('/dashboard');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/auth/login');
    response = await request('/auth/restablecer', { token, password: 'clave-nueva', confirmPassword: 'clave-nueva' }, false);
    assert.equal(response.status, 400);
    response = await request('/auth/login', { usernameOrEmail: 'primary@example.test', password: 'clave-nueva' }, false);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/dashboard');
  } finally {
    nodemailer.createTransport = originalTransport;
    if (server) await new Promise((resolve) => server.close(resolve));
    if (client) await client.end();
    await sequelize.close();
  }
});
