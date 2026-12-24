import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import * as nodemailer from "nodemailer";

@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private isEthereal = false;

  async onModuleInit() {
    await this.initTransporter();
  }

  private async initTransporter() {
    const host = process.env.SMTP_HOST;
    const port = process.env.SMTP_PORT
      ? parseInt(process.env.SMTP_PORT, 10)
      : undefined;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (host && port && user && pass) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });
      this.isEthereal = false;
      this.logger.log(`Initialized SMTP transporter for ${host}:${port}`);
    } else {
      // Fallback to Ethereal email for local development/testing
      try {
        const testAccount = await nodemailer.createTestAccount();
        this.transporter = nodemailer.createTransport({
          host: testAccount.smtp.host,
          port: testAccount.smtp.port,
          secure: testAccount.smtp.secure,
          auth: {
            user: testAccount.user,
            pass: testAccount.pass,
          },
        });
        this.isEthereal = true;
        this.logger.log(
          `Initialized Ethereal dev email transporter (${testAccount.user})`,
        );
      } catch (err) {
        this.logger.error("Failed to initialize Ethereal test account", err);
      }
    }
  }

  async sendVerificationOtp(
    to: string,
    otp: string,
    fullName?: string,
  ): Promise<void> {
    if (!this.transporter) {
      await this.initTransporter();
    }

    if (!this.transporter) {
      this.logger.error(
        "Email transporter is not initialized. Cannot send email.",
      );
      return;
    }

    const fromAddress =
      process.env.SMTP_FROM || '"Mokushiken" <noreply@mokushiken.com>';
    const recipientName = fullName ? fullName.trim() : "Learner";

    const mailOptions: nodemailer.SendMailOptions = {
      from: fromAddress,
      to,
      subject: `Your Mokushiken Verification Code: ${otp}`,
      text: `Hello ${recipientName},\n\nYour verification code is: ${otp}\n\nThis code will expire in 15 minutes.\nIf you did not request this code, please ignore this email.\n\nBest regards,\nMokushiken Team`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
          <h2 style="color: #1a202c; margin-bottom: 16px;">Welcome to Mokushiken!</h2>
          <p style="color: #4a5568; font-size: 16px; line-height: 1.5;">
            Hello <strong>${recipientName}</strong>,
          </p>
          <p style="color: #4a5568; font-size: 16px; line-height: 1.5;">
            Thank you for registering with Mokushiken. Please use the following 6-digit verification code to confirm your email address and activate your account:
          </p>
          <div style="margin: 28px 0; text-align: center;">
            <span style="display: inline-block; font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #2b6cb0; background-color: #ebf8ff; padding: 12px 28px; border-radius: 6px; border: 1px dashed #bee3f8;">
              ${otp}
            </span>
          </div>
          <p style="color: #718096; font-size: 14px; line-height: 1.5;">
            This verification code is valid for <strong>15 minutes</strong>.
          </p>
          <p style="color: #a0aec0; font-size: 12px; margin-top: 32px; border-top: 1px solid #edf2f7; padding-top: 16px;">
            If you did not create an account with Mokushiken, you can safely ignore this email.
          </p>
        </div>
      `,
    };

    try {
      const info = await this.transporter.sendMail(mailOptions);
      this.logger.log(
        `Verification email sent to ${to} (Message ID: ${info.messageId})`,
      );

      if (this.isEthereal) {
        const previewUrl = nodemailer.getTestMessageUrl(info);
        this.logger.log(`[Ethereal Email Preview URL]: ${previewUrl}`);
      }
    } catch (error) {
      this.logger.error(`Failed to send verification email to ${to}:`, error);
      throw error;
    }
  }
}
