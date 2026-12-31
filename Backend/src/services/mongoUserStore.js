import crypto from 'node:crypto';

import { normalizeRole, VALID_ROLES } from '../auth/roles.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizePhone(raw) {
  return String(raw ?? '').replace(/[\s\-()+]/g, '').trim();
}

export function validateUserRegistration(payload) {
  const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const phone = normalizePhone(payload?.phone);
  const password = typeof payload?.password === 'string' ? payload.password : '';
  const role = payload?.role === undefined ? 'resident' : normalizeRole(payload?.role);

  const errors = [];
  if (name.length < 2) {
    errors.push('Name must be at least 2 characters');
  }
  if (!EMAIL_REGEX.test(email)) {
    errors.push('Enter a valid email address');
  }
  if (!/^\d{10,15}$/.test(phone)) {
    errors.push('Phone number must be 10 to 15 digits');
  }
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.push('Password must be at least 8 characters and include a letter and a number');
  }
  if (!role) {
    errors.push(`Role must be one of: ${VALID_ROLES.join(', ')}`);
  }

  if (errors.length > 0) {
    const err = new Error(errors.join('; '));
    err.statusCode = 400;
    throw err;
  }

  return { name, email, phone, password, role };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHashHex) {
  if (!salt || !expectedHashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class MongoUserStore {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  #collection() {
    return this.dbManager.getCollection('users');
  }

  async createAccount(payload) {
    const { name, email, phone, password, role } = validateUserRegistration(payload);
    const col = this.#collection();

    const existingEmail = await col.findOne({ email }, { projection: { _id: 0, id: 1 } });
    if (existingEmail) {
      const err = new Error('An account with this email ID already exists.');
      err.statusCode = 409;
      throw err;
    }

    const existingPhone = await col.findOne({ phone }, { projection: { _id: 0, id: 1 } });
    if (existingPhone) {
      const err = new Error('An account with this phone number already exists.');
      err.statusCode = 409;
      throw err;
    }

    const { salt, hash } = hashPassword(password);
    const nowIso = new Date().toISOString();
    const userDoc = {
      id: crypto.randomUUID(),
      name,
      email,
      phone,
      role,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: nowIso,
    };

    try {
      const insertResult = await col.insertOne({ ...userDoc });
      if (!insertResult?.acknowledged || !insertResult?.insertedId) {
        const ackErr = new Error('Database did not confirm that the account was saved.');
        ackErr.statusCode = 500;
        throw ackErr;
      }
    } catch (err) {
      if (err?.code === 11000) {
        const dupErr = new Error('An account with this email ID or phone number already exists.');
        dupErr.statusCode = 409;
        throw dupErr;
      }
      if (
        err?.name === 'MongoNetworkError' ||
        err?.name === 'MongoServerSelectionError' ||
        err?.name === 'MongoTopologyClosedError'
      ) {
        this.dbManager.markDisconnected(err.message);
        const netErr = new Error('Database connection lost. Account was not saved.');
        netErr.statusCode = 503;
        throw netErr;
      }
      throw err;
    }

    return {
      id: userDoc.id,
      name: userDoc.name,
      email: userDoc.email,
      phone: userDoc.phone,
      role: userDoc.role || 'resident',
      createdAt: userDoc.createdAt,
    };
  }

  async authenticateUser(payload) {
    const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const password = typeof payload?.password === 'string' ? payload.password : '';

    if (!EMAIL_REGEX.test(email) || !password) {
      const err = new Error('Please enter a valid email ID and password.');
      err.statusCode = 400;
      throw err;
    }

    const col = this.#collection();
    const userDoc = await col.findOne({ email }, { projection: { _id: 0 } });
    if (!userDoc || !verifyPassword(password, userDoc.passwordSalt, userDoc.passwordHash)) {
      const err = new Error('Invalid email or password. Please check your credentials and try again.');
      err.statusCode = 401;
      throw err;
    }

    return {
      id: userDoc.id,
      name: userDoc.name,
      email: userDoc.email,
      phone: userDoc.phone,
      role: userDoc.role || 'resident',
      createdAt: userDoc.createdAt,
    };
  }

  async listUsers() {
    return this.#collection()
      .find({}, { projection: { _id: 0, passwordHash: 0, passwordSalt: 0, resetTokenHash: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async updateUserRole(id, rawRole) {
    const role = normalizeRole(rawRole);
    if (!role) {
      const err = new Error(`Role must be one of: ${VALID_ROLES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    const updated = await this.#collection().findOneAndUpdate(
      { id },
      { $set: { role } },
      {
        returnDocument: 'after',
        projection: { _id: 0, passwordHash: 0, passwordSalt: 0, resetTokenHash: 0 },
      },
    );
    return updated || null;
  }

  async findById(id) {
    const userDoc = await this.#collection().findOne(
      { id },
      { projection: { _id: 0, passwordHash: 0, passwordSalt: 0, resetTokenHash: 0 } },
    );
    return userDoc || null;
  }

  async requestPasswordReset(rawEmail, { ttlSeconds = 900 } = {}) {
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(email)) {
      const err = new Error('Enter a valid email address.');
      err.statusCode = 400;
      throw err;
    }

    const col = this.#collection();
    const userDoc = await col.findOne({ email }, { projection: { _id: 0 } });
    if (!userDoc) {
      const err = new Error('No account found with this email ID.');
      err.statusCode = 404;
      throw err;
    }

    const resetToken = crypto.randomBytes(16).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    const updated = await col.findOneAndUpdate(
      { id: userDoc.id },
      { $set: { resetTokenHash, resetTokenExpiresAt: expiresAt } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    if (!updated) {
      const err = new Error('Unable to save password reset token.');
      err.statusCode = 500;
      throw err;
    }

    return {
      user: { id: userDoc.id, name: userDoc.name, email: userDoc.email },
      resetToken,
      expiresAt,
    };
  }

  async clearPasswordResetToken(userId) {
    await this.#collection().findOneAndUpdate(
      { id: userId },
      { $unset: { resetTokenHash: '', resetTokenExpiresAt: '' } },
    );
  }

  async resetPassword({ email: rawEmail, token: rawToken, newPassword }) {
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    const password = typeof newPassword === 'string' ? newPassword : '';

    if (!EMAIL_REGEX.test(email) || !token) {
      const err = new Error('Email ID and reset token are required.');
      err.statusCode = 400;
      throw err;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      const err = new Error(
        'New password must be at least 8 characters and include a letter and a number.',
      );
      err.statusCode = 400;
      throw err;
    }

    const col = this.#collection();
    const userDoc = await col.findOne({ email }, { projection: { _id: 0 } });
    if (!userDoc || !userDoc.resetTokenHash || !userDoc.resetTokenExpiresAt) {
      const err = new Error('Invalid or expired password reset token.');
      err.statusCode = 400;
      throw err;
    }

    const expiresMs = Date.parse(userDoc.resetTokenExpiresAt);
    if (Number.isNaN(expiresMs) || Date.now() > expiresMs) {
      await this.clearPasswordResetToken(userDoc.id);
      const err = new Error('Password reset token has expired. Please request a new one.');
      err.statusCode = 400;
      throw err;
    }

    const providedHash = crypto.createHash('sha256').update(token).digest();
    const storedHash = Buffer.from(userDoc.resetTokenHash, 'hex');
    if (
      providedHash.length !== storedHash.length ||
      !crypto.timingSafeEqual(providedHash, storedHash)
    ) {
      const err = new Error('Invalid or expired password reset token.');
      err.statusCode = 400;
      throw err;
    }

    const { salt, hash } = hashPassword(password);
    const updated = await col.findOneAndUpdate(
      { id: userDoc.id },
      {
        $set: { passwordHash: hash, passwordSalt: salt },
        $unset: { resetTokenHash: '', resetTokenExpiresAt: '' },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    if (!updated) {
      const err = new Error('Database did not confirm password reset.');
      err.statusCode = 500;
      throw err;
    }

    return {
      id: userDoc.id,
      name: userDoc.name,
      email: userDoc.email,
    };
  }
}
