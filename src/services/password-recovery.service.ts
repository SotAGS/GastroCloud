import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { col, fn, Op, Transaction, where } from 'sequelize';
import { sequelize } from '../config/database.config';
import { env, isProduction } from '../config/env.config';
import { Company, Local, User } from '../models';
import { HttpError } from '../utils/http-error.util';

const TOKEN_LIFETIME_MS = 30 * 60 * 1000;
const REQUEST_INTERVAL_MS = 60 * 1000;
const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

function mailSettings() {
  const settings = env.recovery;
  let url: URL;
  try {
    url = new URL(settings.baseUrl);
  } catch {
    throw new HttpError(503, 'La recuperación por correo no está configurada. Contacta al administrador.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || (isProduction && url.protocol !== 'https:') ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !settings.host || !settings.user || !settings.password || !settings.from ||
      !Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) {
    throw new HttpError(503, 'La recuperación por correo no está configurada. Contacta al administrador.');
  }
  return { ...settings, origin: url.origin };
}

async function activeCompanyFor(user: User, transaction: Transaction): Promise<Company | null> {
  if (!user.isActive || !user.companyId || !user.localId) return null;
  const company = await Company.findOne({ where: { id: user.companyId, isActive: true }, transaction });
  if (!company) return null;
  const local = await Local.findOne({ where: { id: user.localId, companyId: company.id, isActive: true }, transaction });
  return local ? company : null;
}

export class PasswordRecoveryService {
  async request(email: string, recoveryEmail: string): Promise<void> {
    const settings = mailSettings();
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const recipient = await sequelize.transaction(async (transaction) => {
      const users = await User.findAll({
        where: { [Op.and]: [where(fn('lower', col('email')), email.trim().toLowerCase()), where(fn('lower', col('recovery_email')), recoveryEmail.trim().toLowerCase())] },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (users.length !== 1) return null;
      const user = users[0];
      if (!user.recoveryEmail || !await activeCompanyFor(user, transaction)) return null;
      if (user.resetRequestedAt && now.getTime() - user.resetRequestedAt.getTime() < REQUEST_INTERVAL_MS) return null;
      user.resetTokenHash = hashToken(token);
      user.resetExpiresAt = new Date(now.getTime() + TOKEN_LIFETIME_MS);
      user.resetRequestedAt = now;
      await user.save({ transaction });
      return user.recoveryEmail;
    });
    if (!recipient) return;

    const link = `${settings.origin}/auth/restablecer#${token}`;
    const transport = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      requireTLS: settings.port !== 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
      auth: { user: settings.user, pass: settings.password },
    });
    try {
      await transport.sendMail({
        from: settings.from,
        to: recipient,
        subject: 'Recuperar contraseña de GastroCloud',
        text: `Para crear una nueva contraseña, abre este enlace durante los próximos 30 minutos:\n\n${link}\n\nSi no solicitaste el cambio, ignora este mensaje.`,
      });
    } catch (error) {
      const mailError = error as { code?: string; responseCode?: number; command?: string };
      console.error('No se pudo enviar el correo de recuperación.', { code: mailError.code, responseCode: mailError.responseCode, command: mailError.command });
    } finally {
      transport.close();
    }
  }

  async reset(token: string, password: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new HttpError(400, 'El enlace de recuperación es inválido o venció.');
    if (Array.from(password).length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres y no superar 72 bytes.');
    }
    await sequelize.transaction(async (transaction) => {
      const user = await User.findOne({
        where: { resetTokenHash: hashToken(token), resetExpiresAt: { [Op.gt]: new Date() } },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) throw new HttpError(400, 'El enlace de recuperación es inválido o venció.');
      const company = await activeCompanyFor(user, transaction);
      if (!company) throw new HttpError(400, 'El enlace de recuperación es inválido o venció.');
      if (company.isSupportOperator && Array.from(password).length < 12) {
        throw new HttpError(400, 'Las cuentas de soporte requieren al menos 12 caracteres.');
      }
      user.passwordHash = await bcrypt.hash(password, 10);
      user.resetTokenHash = null;
      user.resetExpiresAt = null;
      user.resetRequestedAt = null;
      user.authVersion += 1;
      await user.save({ transaction });
    });
  }
}
