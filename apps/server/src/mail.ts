/**
 * Outgoing email (verification and password-reset codes). Set SMTP_URL, e.g.
 * smtps://user:password@smtp.example.com:465, and MAIL_FROM. Without SMTP_URL, mail is printed to the
 * server console and kept in the admin log, so a self-hosted server works without any mail account.
 */
export type Mail = { to: string; subject: string; text: string };
export type Mailer = (m: Mail) => Promise<void>;

export function createMailer(log: (m: Mail) => void): Mailer {
  const url = process.env.SMTP_URL;
  if (!url) {
    return async (m) => {
      console.log(`[mail] to ${m.to}: ${m.subject}\n${m.text}\n`);
      log(m);
    };
  }
  let transport: { sendMail: (o: object) => Promise<unknown> } | null = null;
  return async (m) => {
    if (!transport) {
      const nodemailer = (await import('nodemailer')).default;
      transport = nodemailer.createTransport(url);
    }
    await transport.sendMail({ from: process.env.MAIL_FROM || 'DaggerSpire <no-reply@localhost>', to: m.to, subject: m.subject, text: m.text });
    log({ ...m, text: '(sent by SMTP)' });
  };
}
