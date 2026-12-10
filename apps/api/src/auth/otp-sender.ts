import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

export const OTP_SENDER = Symbol('OTP_SENDER');

export interface OtpSender {
  send(mobile: string, otp: string): Promise<void>;
}

/** Development only (OTP_DEV_MODE=true): prints the OTP instead of sending an SMS. Refused in production by config. */
@Injectable()
export class ConsoleOtpSender implements OtpSender {
  private readonly logger = new Logger('DevOtp');
  async send(mobile: string, otp: string): Promise<void> {
    this.logger.warn(`[DEV ONLY] OTP for ${mobile} is ${otp}`);
  }
}

/**
 * Used when no SMS vendor is wired in. Fails loudly instead of pretending to send.
 * Replace with the DLT-registered vendor implementation (open decision: SMS sender).
 */
@Injectable()
export class UnconfiguredOtpSender implements OtpSender {
  async send(): Promise<void> {
    throw new ServiceUnavailableException({
      code: 'SMS_NOT_CONFIGURED',
      message: 'Sign-in by SMS is not available right now. Please contact support.',
    });
  }
}

/** The SMS text. Short, no link (DLT templates and phishing filters both prefer plain text). */
export const otpMessage = (otp: string) =>
  `${otp} is your Amigo sign-in code. It expires in 5 minutes. Do not share it with anyone.`;

type Fetch = typeof fetch;

const smsFailed = () =>
  new ServiceUnavailableException({
    code: 'SMS_FAILED',
    message: 'We could not send the code right now. Please try again in a minute.',
  });

/**
 * MSG91 (India, DLT). Sends OUR code through MSG91's OTP API so codes are still generated, hashed and checked here.
 * The DLT template registered with MSG91 must contain the ##OTP## variable.
 */
export class Msg91OtpSender implements OtpSender {
  private readonly logger = new Logger('Msg91');
  constructor(
    private readonly authKey: string,
    private readonly templateId: string,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  async send(mobile: string, otp: string): Promise<void> {
    const url = new URL('https://control.msg91.com/api/v5/otp');
    url.searchParams.set('template_id', this.templateId);
    url.searchParams.set('mobile', mobile.replace(/^\+/, ''));
    url.searchParams.set('otp', otp);
    let ok = false;
    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { authkey: this.authKey, 'content-type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => null)) as { type?: string } | null;
      ok = res.ok && body?.type !== 'error';
      if (!ok) this.logger.error(`MSG91 refused the message (HTTP ${res.status})`);
    } catch (e) {
      this.logger.error(`MSG91 unreachable: ${(e as Error).message}`);
    }
    if (!ok) throw smsFailed();
  }
}

/** Twilio Programmable Messaging. `from` is a Twilio number (+1...) or a Messaging Service SID (MG...). */
export class TwilioOtpSender implements OtpSender {
  private readonly logger = new Logger('Twilio');
  constructor(
    private readonly accountSid: string,
    private readonly authToken: string,
    private readonly from: string,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  async send(mobile: string, otp: string): Promise<void> {
    const form = new URLSearchParams({ To: mobile, Body: otpMessage(otp) });
    form.set(this.from.startsWith('MG') ? 'MessagingServiceSid' : 'From', this.from);
    let ok = false;
    try {
      const res = await this.fetchFn(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            authorization: `Basic ${Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64')}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(10_000),
        },
      );
      ok = res.ok;
      if (!ok) this.logger.error(`Twilio refused the message (HTTP ${res.status})`);
    } catch (e) {
      this.logger.error(`Twilio unreachable: ${(e as Error).message}`);
    }
    if (!ok) throw smsFailed();
  }
}
