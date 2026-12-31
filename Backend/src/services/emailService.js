export class EmailService {
  constructor({ mode = 'mock', sender, logger = console } = {}) {
    this.mode = mode;
    this.sender = sender;
    this.logger = logger;
  }

  async sendPasswordResetEmail({ toEmail, name, resetToken, expiresAt }) {
    if (this.mode === 'disabled') {
      return {
        delivered: false,
        error: 'Email service is disabled. Unable to send reset instructions.',
      };
    }

    try {
      if (typeof this.sender === 'function') {
        await this.sender({ toEmail, name, resetToken, expiresAt });
      } else {
        this.logger.log(
          `[EmailService:${this.mode}] Password reset email prepared for ${toEmail} (expires ${expiresAt})`,
        );
      }
      return { delivered: true };
    } catch (err) {
      const message = err?.message || 'Email delivery failed unexpectedly.';
      this.logger.error(`[EmailService] Failed to send reset email to ${toEmail}: ${message}`);
      return {
        delivered: false,
        error: `Email service error: ${message}`,
      };
    }
  }
}
