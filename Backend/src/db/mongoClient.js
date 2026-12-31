import { MongoClient } from 'mongodb';

import { validateMongoUri } from '../config/env.js';

export class MongoConnectionManager {
  constructor(mongoConfig, { clientFactory, logger = console } = {}) {
    this.config = mongoConfig;
    this.clientFactory = clientFactory || ((uri, options) => new MongoClient(uri, options));
    this.logger = logger;

    this.client = null;
    this.db = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
    this.lastError = null;
    this.lastConnectedAt = null;
    this.reconnectAttempts = 0;
    this._reconnectTimer = null;
    this._closing = false;
    this._connectingPromise = null;
  }

  isConnected() {
    return this.status === 'connected' && this.db !== null;
  }

  getStatus() {
    return {
      status: this.status,
      connected: this.isConnected(),
      dbName: this.config.dbName,
      lastError: this.lastError,
      lastConnectedAt: this.lastConnectedAt,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  async connect() {
    if (this._closing) return false;
    if (this.isConnected()) return true;
    if (this._connectingPromise) return this._connectingPromise;

    this._connectingPromise = this.#attemptConnect();
    try {
      return await this._connectingPromise;
    } finally {
      this._connectingPromise = null;
    }
  }

  async #attemptConnect() {
    const validation = validateMongoUri(this.config.uri);
    if (!validation.valid) {
      this.status = 'error';
      this.db = null;
      this.lastError = validation.error;
      this.logger.error(`[DB] Invalid MongoDB configuration: ${validation.error}`);
      return false;
    }

    if (!this.config.dbName || !this.config.dbName.trim()) {
      this.status = 'error';
      this.db = null;
      this.lastError = 'MONGODB_DB_NAME is missing or empty.';
      this.logger.error(`[DB] ${this.lastError}`);
      return false;
    }

    this.status = 'connecting';
    this.#clearReconnectTimer();

    try {
      if (this.client) {
        await this.client.close().catch(() => {});
        this.client = null;
      }

      const client = this.clientFactory(validation.uri, {
        connectTimeoutMS: this.config.connectTimeoutMS,
        serverSelectionTimeoutMS: this.config.serverSelectionTimeoutMS,
        maxPoolSize: this.config.maxPoolSize,
      });

      this.#attachLifecycleListeners(client);

      await client.connect();
      const db = client.db(this.config.dbName);
      await db.command({ ping: 1 });

      this.client = client;
      this.db = db;
      this.status = 'connected';
      this.lastError = null;
      this.lastConnectedAt = new Date().toISOString();
      this.reconnectAttempts = 0;
      this.logger.log(`[DB] Connected to MongoDB database "${this.config.dbName}".`);
      return true;
    } catch (err) {
      this.db = null;
      this.status = 'disconnected';
      this.lastError = err?.message || 'Unable to connect to MongoDB';
      this.reconnectAttempts += 1;
      this.logger.error(
        `[DB] Disconnected (attempt ${this.reconnectAttempts}): ${this.lastError}`,
      );
      this.scheduleReconnect();
      return false;
    }
  }

  #attachLifecycleListeners(client) {
    if (typeof client.on !== 'function') return;

    const handleDisconnect = (reason) => {
      if (this._closing || this.status === 'disconnected') return;
      this.db = null;
      this.status = 'disconnected';
      this.lastError = reason || 'MongoDB connection lost';
      this.logger.error(`[DB] Connection lost: ${this.lastError}`);
      this.scheduleReconnect();
    };

    client.on('close', () => handleDisconnect('MongoDB client closed'));
    client.on('topologyClosed', () => handleDisconnect('MongoDB topology closed'));
    client.on('serverHeartbeatFailed', (event) => {
      const msg = event?.failure?.message || 'MongoDB heartbeat failed';
      handleDisconnect(msg);
    });
  }

  scheduleReconnect() {
    if (this._closing || this._reconnectTimer) return;
    const delay = this.config.reconnectIntervalMS || 5000;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (!this._closing && !this.isConnected()) {
        this.connect().catch(() => {});
      }
    }, delay);
    if (typeof this._reconnectTimer.unref === 'function') {
      this._reconnectTimer.unref();
    }
  }

  #clearReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  async ping() {
    if (!this.isConnected()) return false;
    try {
      await this.db.command({ ping: 1 });
      return true;
    } catch (err) {
      this.markDisconnected(err?.message || 'MongoDB ping failed');
      return false;
    }
  }

  markDisconnected(reason) {
    this.db = null;
    this.status = 'disconnected';
    this.lastError = reason || 'MongoDB connection lost';
    this.scheduleReconnect();
  }

  getCollection(name) {
    if (!this.isConnected()) {
      const err = new Error('Database is disconnected. Cannot execute query.');
      err.statusCode = 503;
      throw err;
    }
    return this.db.collection(name);
  }

  async close() {
    this._closing = true;
    this.#clearReconnectTimer();
    this.db = null;
    this.status = 'disconnected';
    if (this.client) {
      await this.client.close().catch(() => {});
      this.client = null;
    }
  }
}
