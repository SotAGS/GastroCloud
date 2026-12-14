const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const nodemailer = require('nodemailer');
const { Op } = require('sequelize');
const { validationResult } = require('express-validator');
const { sequelize } = require('../dist/config/database.config.js');
const { env } = require('../dist/config/env.config.js');
const { User, Company, Local } = require('../dist/models');
const { PasswordRecoveryService } = require('../dist/services/password-recovery.service.js');
const { registerValidator } = require('../dist/validators/auth.validator.js');
const { createUserValidator } = require('../dist/validators/security.validator.js');
const { SecurityService } = require('../dist/services/security.service.js');

async function fixture(fn) {
  const originals = [User.findOne, User.findAll, Company.findOne, Local.findOne, sequelize.transaction, nodemailer.createTransport];
  const settings = { ...env.recovery };
  Object.assign(env.recovery, {
    baseUrl: 'http://localhost:3000', host: 'smtp.example.test', port: 587,
    user: 'test', password: 'test', from: 'noreply@example.test',
  });
  const sent = [];
  const user = {
    id: 'user', username: 'owner', email: 'primary@example.test', recoveryEmail: 'backup@example.test',
    companyId: 'company', localId: 'local', isActive: true, authVersion: 0,
    resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null,
    async save() {},
  };
  User.findAll = async () => [user];
  User.findOne = async ({ where }) => {
    if (where[Op.or]) {
      return where[Op.or].some((item) => item.username === user.username || item.email === user.email) ? user : null;
    }
    return where.resetTokenHash === user.resetTokenHash && user.resetExpiresAt > where.resetExpiresAt[Op.gt]
      ? user : null;
  };
  Company.findOne = async () => ({ id: 'company', isSupportOperator: false });
  Local.findOne = async () => ({ id: 'local' });
  sequelize.transaction = async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } });
  nodemailer.createTransport = () => ({
    async sendMail(mail) { sent.push(mail); },
    close() {},
  });
  try {
    await fn({ user, sent, service: new PasswordRecoveryService() });
  } finally {
    [User.findOne, User.findAll, Company.findOne, Local.findOne, sequelize.transaction, nodemailer.createTransport] = originals;
    Object.assign(env.recovery, settings);
  }
}

test('envía un enlace al correo secundario y guarda solo el hash', async () => fixture(async ({ user, sent, service }) => {
  await service.request('primary@example.test', 'backup@example.test');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'backup@example.test');
  const token = sent[0].text.match(/\/auth\/restablecer#([a-f0-9]{64})/)[1];
  assert.equal(user.resetTokenHash, crypto.createHash('sha256').update(token).digest('hex'));
  assert.ok(user.resetExpiresAt.getTime() > Date.now());
  await service.request('primary@example.test', 'backup@example.test');
  await service.request('missing@example.test', 'backup@example.test');
  assert.equal(sent.length, 1);
}));

test('el enlace cambia la clave una sola vez e invalida sesiones anteriores', async () => fixture(async ({ user, sent, service }) => {
  await service.request('primary@example.test', 'backup@example.test');
  const token = sent[0].text.match(/#([a-f0-9]{64})/)[1];
  await service.reset(token, 'nueva-clave-segura');
  assert.equal(await bcrypt.compare('nueva-clave-segura', user.passwordHash), true);
  assert.equal(user.authVersion, 1);
  assert.equal(user.resetTokenHash, null);
  await assert.rejects(service.reset(token, 'otra-clave-segura'), { statusCode: 400 });
}));

test('un enlace vencido o una cuenta inactiva no cambia la contraseña', async () => fixture(async ({ user, sent, service }) => {
  await service.request('primary@example.test', 'backup@example.test');
  const token = sent[0].text.match(/#([a-f0-9]{64})/)[1];
  user.resetExpiresAt = new Date(Date.now() - 1);
  await assert.rejects(service.reset(token, 'nueva-clave-segura'), { statusCode: 400 });
  user.resetExpiresAt = new Date(Date.now() + 10000);
  user.isActive = false;
  await assert.rejects(service.reset(token, 'nueva-clave-segura'), { statusCode: 400 });
  assert.equal(user.authVersion, 0);
}));

test('la contraseña de recuperación respeta los límites y la política de soporte', async () => fixture(async ({ sent, service }) => {
  await service.request('primary@example.test', 'backup@example.test');
  const token = sent[0].text.match(/#([a-f0-9]{64})/)[1];
  await assert.rejects(service.reset(token, 'corta'), { statusCode: 400 });
  await assert.rejects(service.reset(token, 'á'.repeat(37)), { statusCode: 400 });
  Company.findOne = async () => ({ id: 'company', isSupportOperator: true });
  await assert.rejects(service.reset(token, 'ocho-letras'), { statusCode: 400 });
  await service.reset(token, 'contraseña-soporte');
}));

test('solo un administrador puede cambiar el correo secundario de un usuario existente', async () => {
  const service = new SecurityService();
  service.userRepository.findById = async () => ({ id: 'target', recoveryEmail: 'old@example.test' });
  service.ensureUniqueUserFields = async () => {};
  await assert.rejects(service.updateUser('target', {
    username: 'target', email: 'main@example.test', recoveryEmail: 'new@example.test',
  }, 'company', 'GERENTE'), { statusCode: 403 });
});

test('el registro y la creación de usuarios exigen un correo secundario distinto', async () => {
  for (const [validators, body] of [
    [registerValidator, { companyName: 'Empresa', localName: 'Sucursal', email: 'main@example.test', password: 'password' }],
    [createUserValidator, { fullName: 'Nombre', username: 'nombre', email: 'main@example.test', password: 'password', roleId: 'role' }],
  ]) {
    for (const recoveryEmail of ['', 'main@example.test', 'backup@example.test']) {
      const req = { body: { ...body, recoveryEmail } };
      for (const validator of validators) await validator.run(req);
      assert.equal(validationResult(req).isEmpty(), recoveryEmail === 'backup@example.test');
    }
  }
});
