import { Router, text as textParser, type Request, type Response } from 'express';
import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { logger } from '../lib/logger';
import { authLimiter } from '../middleware/rateLimit';

const router = Router();

const SUPPORT_EMAIL = 'support@getauryx.com';
const FROM_ADDRESS = process.env.RESEND_FROM_EMAIL?.trim() || 'Auryx Support <support@getauryx.com>';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ORIGIN = 'https://legal.getauryx.com';

// CORS بسيط بلا preflight: الطلب يصل Content-Type: text/plain (simple request)
router.use((_req: Request, res: Response, next) => {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Vary', 'Origin');
  next();
});

// معزول故意ًا عن emailService المستقر: نفس المزوّدات ونفس أسماء المتغيرات.
async function sendMail(to: string, subject: string, html: string): Promise<void> {
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const result = await new Resend(resendKey).emails.send({ from: FROM_ADDRESS, to, subject, html });
    if (result.error) throw new Error(result.error.message);
    return;
  }
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (user && pass) {
    const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587, secure: false, auth: { user, pass } });
    await transporter.sendMail({ from: `"Auryx Vault" <${user}>`, to, subject, html });
    return;
  }
  throw new Error('Email provider not configured');
}

function wrap(body: string): string {
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"></head>
<body style="background:#0A0A0C;color:#C6C6CD;font-family:Arial,Helvetica,sans-serif;margin:0;padding:24px">
<div style="max-width:560px;margin:0 auto;background:#141416;border:1px solid #232328;border-radius:20px;padding:36px;text-align:center">
<div style="font-size:22px;font-weight:700;color:#E8C547;letter-spacing:3px">⬡ AURYX</div>
<div style="font-size:12px;color:#6E6E76;margin:6px 0 26px">عالمك. محمي للأبد.</div>
${body}
<div style="margin-top:26px;font-size:11px;color:#6E6E76">بريد تلقائي من نظام Auryx — لا ترد عليه مباشرةً.</div>
</div></body></html>`;
}

router.post('/request', authLimiter, textParser({ type: '*/*', limit: '10kb' }), async (req: Request, res: Response): Promise<void> => {
  try {
    let payload: Record<string, unknown> = {};
    try { payload = JSON.parse(typeof req.body === 'string' ? req.body : '{}'); } catch { payload = {}; }
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const page = typeof payload.page === 'string' ? payload.page.slice(0, 200) : '';
    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ ok: false, error: 'صيغة البريد غير صحيحة.' });
      return;
    }
    logger.info({ email, page }, 'Account deletion request received');

    const supportHtml = wrap(`
      <p style="font-size:15px;color:#F2F2F4;line-height:2">طلب حذف حساب جديد من صفحة خارج التطبيق.</p>
      <p style="font-size:14px;line-height:2.2;color:#C6C6CD">البريد الرسمي: <strong style="color:#E8C547">${email}</strong><br>مصدر الطلب: ${page || 'غير معروف'}</p>
      <p style="font-size:12.5px;color:#8F8F98;line-height:2">عالج الطلب يدويًا خلال 7 أيام. تذكّر: تسجيل دخول المستخدم خلال فترة المعالجة يلغي الطلب تلقائيًا.</p>
    `);
    const receiptHtml = wrap(`
      <p style="font-size:15px;color:#F2F2F4;line-height:2">استلمنا طلب حذف حساب Auryx المرتبط بهذا البريد.</p>
      <p style="font-size:13px;color:#8F8F98;line-height:2">تُعالَج الطلبات يدويًا لكل حساب وعادةً خلال 7 أيام، ويمكنك استخدام حسابك بشكل طبيعي خلال هذه المدة. إذا سجّلت الدخول إلى حسابك خلال فترة المعالجة، يُلغى الطلب تلقائيًا.</p>
      <p style="font-size:12.5px;color:#8F8F98;line-height:2">إن لم تكن أنت من أرسل الطلب، تجاهل هذه الرسالة ولن يُحذف شيء.</p>
    `);

    await sendMail(SUPPORT_EMAIL, `طلب حذف حساب Auryx — ${email}`, supportHtml);
    sendMail(email, 'تم استلام طلب حذف حساب Auryx', receiptHtml).catch(err =>
      logger.error({ err, email }, 'Deletion receipt mail failed'),
    );
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, 'Account deletion request failed');
    res.status(502).json({ ok: false, error: 'تعذر إرسال الطلب الآن. حاول مجددًا أو راسل الدعم مباشرة.' });
  }
});

export default router;