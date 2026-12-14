/**
 * test/escape-html.test.mjs — اختبارات دالة escapeHtml ضد ثغرة Stored XSS.
 *
 * يغطي:
 * 1. حقن <img src=x onerror=alert(1)> يظهر كنص غير قابل للتنفيذ.
 * 2. الأحرف الخاصة: & < > " '
 * 3. القيم null/undefined تُحول إلى سلسلة فارغة.
 * 4. النص العادي لا يتغير.
 */

import assert from 'node:assert';
import { escapeHtml } from '../src/lib/html.ts';

// ── 1. حقن صورة بخبيث على شكل onerror ──
const xssPayload = '<img src=x onerror=alert(1)>';
const escapedXss = escapeHtml(xssPayload);
assert.strictEqual(
  escapedXss,
  '&lt;img src=x onerror=alert(1)&gt;',
  'يجب أن يُحول <img ... onerror=...> إلى كيانات HTML غير قابلة للتنفيذ',
);
// تأكد من أن سلسلة الإخراج لا تحتوي على علامات < أو > خامّة
assert.ok(!escapedXss.includes('<'), 'لا يجب أن يحتوي المخرج على < خام');
assert.ok(!escapedXss.includes('>'), 'لا يجب أن يحتوي المخرج على > خام');

// ── 2. الأحرف الخاصة ──
assert.strictEqual(escapeHtml('&'), '&amp;', 'ampersand');
assert.strictEqual(escapeHtml('<'), '&lt;', 'less-than');
assert.strictEqual(escapeHtml('>'), '&gt;', 'greater-than');
assert.strictEqual(escapeHtml('"'), '&quot;', 'double-quote');
assert.strictEqual(escapeHtml("'"), '&#039;', 'single-quote');

// مزيج من الأحرف الخاصة في نص واحد
assert.strictEqual(
  escapeHtml('<script>&"\'</script>'),
  '&lt;script&gt;&amp;&quot;&#039;&lt;/script&gt;',
  'مزيج من جميع الأحرف الخاصة',
);

// ── 3. قيم فارغة ──
assert.strictEqual(escapeHtml(null), '', 'null → سلسلة فارغة');
assert.strictEqual(escapeHtml(undefined), '', 'undefined → سلسلة فارغة');

// ── 4. نص عادي لا يتغير ──
assert.strictEqual(escapeHtml('مرحباً بالعالم'), 'مرحباً بالعالم', 'نص عربي عادي');
assert.strictEqual(escapeHtml('owner@example.com'), 'owner@example.com', 'بريد إلكتروني عادي');

// ── 5. دمج escapeHtml في سياق HTML حقيقي (محاكاة استخدام المسارات) ──
const ownerName = '<img src=x onerror=alert(1)>';
const safeHtml = `<strong style="color:#D4AF37">${escapeHtml(ownerName)}</strong>`;
assert.strictEqual(
  safeHtml,
  '<strong style="color:#D4AF37">&lt;img src=x onerror=alert(1)&gt;</strong>',
  'يجب أن يظل ownerName آمنًا داخل strong',
);

// تأكد من أن HTML المقصود (مثل <strong>، <p>) لا يزال يعمل
const intendedHtml = `<p>${escapeHtml('تمت الموافقة')}</p>`;
assert.strictEqual(
  intendedHtml,
  '<p>تمت الموافقة</p>',
  'النص الآمن يُدرج داخل p بشكل صحيح',
);

console.log('✅ جميع اختبارات escapeHtml نجحت');
