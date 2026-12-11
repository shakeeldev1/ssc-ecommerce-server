/**
 * Shared layout for every notification email. One document describes the content; the HTML and the
 * plain-text alternative are both rendered from it, so they always say the same thing.
 *
 * HTML is table-based with inline styles so it renders in Gmail, Outlook and mobile clients. There are
 * no images, no external CSS, no scripts and no tracking pixels. Every value that reaches the HTML is
 * escaped, including names, product names, option values and reasons.
 */

export interface EmailBrand {
  storeName: string;
  /** Storefront base URL without a trailing slash. Call-to-action links are built from it. */
  frontendUrl: string;
  /** Shown in the footer when set. */
  supportEmail: string;
  /** Postal address shown in the footer when set. */
  supportAddress: string;
}

export interface EmailItemRow {
  name: string;
  /** Pre-formatted options, for example "Color: Red · Size: M". Empty when the product has none. */
  options: string;
  quantity: number;
  amount: number;
}

export interface EmailCta {
  label: string;
  /** Path on the storefront, for example "/customer/orders". */
  path: string;
}

export interface EmailDocument {
  subject: string;
  /** Hidden preview text shown next to the subject in many inboxes. */
  preheader: string;
  title: string;
  paragraphs: string[];
  items?: EmailItemRow[];
  total?: { label: string; amount: number };
  cta?: EmailCta;
  /** A one-time code shown in a centred block, with a short caption such as the expiry. */
  code?: { value: string; caption: string };
}

export interface RenderContext {
  brand: EmailBrand;
  /** First name of the recipient, or null when unknown. */
  firstName: string | null;
  sentAt: Date;
}

export interface RenderedEmail {
  subject: string;
  /** Plain-text alternative. */
  body: string;
  html: string;
}

const COLORS = {
  navy: '#0b2b6e',
  blue: '#1f5fd6',
  page: '#f3f5f9',
  text: '#111827',
  body: '#374151',
  muted: '#6b7280',
  rule: '#e5e7eb',
} as const;

const FONT = 'Arial, Helvetica, sans-serif';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ESCAPES[char]);

export const formatPkr = (amount: number): string =>
  `PKR ${amount.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Pakistan time, for example "12 Dec 2026, 6:40 pm PKT". */
export const formatSentAt = (date: Date): string => {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatted.replace(/\s?(am|pm)$/i, (match) => match.toLowerCase())} PKT`;
};

/** First word of a full name, or null when there is no usable name. */
export const firstNameOf = (fullName: string | null | undefined): string | null => {
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? first : null;
};

/** "Color: Red · Size: M" from a variant's attributes. Empty when there are none. */
export const formatOptions = (attributes: Record<string, unknown> | null | undefined): string =>
  Object.entries(attributes ?? {})
    .map(([name, value]) => `${name}: ${String(value)}`)
    .join(' · ');

const greetingLine = (firstName: string | null): string => (firstName ? `Hi ${firstName},` : 'Hello,');

const joinUrl = (base: string, path: string): string => `${base.replace(/\/+$/, '')}${path}`;

const sentOn = (sentAt: Date): string => `Sent on ${formatSentAt(sentAt)}.`;

const renderHtml = (doc: EmailDocument, ctx: RenderContext): string => {
  const { brand } = ctx;
  const store = escapeHtml(brand.storeName);

  const paragraphs = [greetingLine(ctx.firstName), ...doc.paragraphs]
    .map(
      (text) =>
        `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:15px;line-height:24px;color:${COLORS.body};">${escapeHtml(text)}</p>`,
    )
    .join('');

  const itemsTable = doc.items?.length
    ? `<tr><td class="px" style="padding:8px 32px 0 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:${FONT};font-size:14px;color:${COLORS.text};">
          <tr>
            <th align="left" style="padding:10px 0;border-bottom:1px solid ${COLORS.rule};font-size:13px;color:${COLORS.muted};font-weight:bold;">Item</th>
            <th align="center" style="padding:10px 8px;border-bottom:1px solid ${COLORS.rule};font-size:13px;color:${COLORS.muted};font-weight:bold;">Qty</th>
            <th align="right" style="padding:10px 0;border-bottom:1px solid ${COLORS.rule};font-size:13px;color:${COLORS.muted};font-weight:bold;">Amount</th>
          </tr>
          ${doc.items
            .map(
              (item) => `<tr>
            <td align="left" valign="top" style="padding:12px 0;border-bottom:1px solid ${COLORS.rule};">
              <div style="font-weight:bold;color:${COLORS.text};">${escapeHtml(item.name)}</div>
              ${item.options ? `<div style="margin-top:2px;font-size:12px;color:${COLORS.muted};">${escapeHtml(item.options)}</div>` : ''}
            </td>
            <td align="center" valign="top" style="padding:12px 8px;border-bottom:1px solid ${COLORS.rule};">${item.quantity}</td>
            <td align="right" valign="top" style="padding:12px 0;border-bottom:1px solid ${COLORS.rule};white-space:nowrap;">${escapeHtml(formatPkr(item.amount))}</td>
          </tr>`,
            )
            .join('')}
          ${
            doc.total
              ? `<tr>
            <td colspan="2" align="right" style="padding:12px 8px 0 0;font-weight:bold;">${escapeHtml(doc.total.label)}</td>
            <td align="right" style="padding:12px 0 0 0;font-weight:bold;white-space:nowrap;">${escapeHtml(formatPkr(doc.total.amount))}</td>
          </tr>`
              : ''
          }
        </table>
      </td></tr>`
    : '';

  const codeBlock = doc.code
    ? `<tr><td class="px" style="padding:8px 32px 8px 32px;" align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
          <tr><td align="center" style="background-color:${COLORS.page};border:1px solid ${COLORS.rule};border-radius:10px;padding:18px 28px;">
            <div style="font-family:'Courier New',Courier,monospace;font-size:32px;line-height:38px;font-weight:bold;letter-spacing:8px;color:${COLORS.navy};">${escapeHtml(doc.code.value)}</div>
          </td></tr>
        </table>
        <div style="margin-top:10px;font-family:${FONT};font-size:13px;line-height:20px;color:${COLORS.muted};">${escapeHtml(doc.code.caption)}</div>
      </td></tr>`
    : '';

  const cta = doc.cta
    ? `<tr><td class="px" style="padding:24px 32px 8px 32px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="center" style="background-color:${COLORS.blue};border-radius:8px;">
            <a href="${escapeHtml(joinUrl(brand.frontendUrl, doc.cta.path))}" style="display:inline-block;padding:12px 24px;font-family:${FONT};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(doc.cta.label)}</a>
          </td></tr>
        </table>
      </td></tr>`
    : '';

  const footerLines = [
    brand.supportEmail ? `Questions? Contact us at ${escapeHtml(brand.supportEmail)}.` : '',
    brand.supportAddress ? escapeHtml(brand.supportAddress) : '',
    'This is an automated message. Please do not reply to it.',
    escapeHtml(sentOn(ctx.sentAt)),
  ]
    .filter(Boolean)
    .map((line) => `<div style="margin-top:4px;">${line}</div>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${escapeHtml(doc.subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .container { width: 100% !important; max-width: 100% !important; }
      .px { padding-left: 20px !important; padding-right: 20px !important; }
      .title { font-size: 20px !important; line-height: 26px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${COLORS.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(doc.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLORS.page};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;border-radius:12px;">
        <tr><td class="px" style="background-color:${COLORS.navy};padding:22px 32px;border-radius:12px 12px 0 0;">
          <span style="font-family:${FONT};font-size:22px;font-weight:bold;letter-spacing:-0.3px;color:#ffffff;">${store}</span>
        </td></tr>
        <tr><td class="px" style="padding:32px 32px 8px 32px;">
          <h1 class="title" style="margin:0 0 18px 0;font-family:${FONT};font-size:24px;line-height:30px;font-weight:bold;color:${COLORS.navy};">${escapeHtml(doc.title)}</h1>
          ${paragraphs}
        </td></tr>
        ${codeBlock}
        ${itemsTable}
        ${cta}
        <tr><td class="px" style="padding:20px 32px 32px 32px;font-family:${FONT};font-size:15px;color:${COLORS.body};">
          The ${store} team
        </td></tr>
        <tr><td class="px" style="background-color:${COLORS.page};padding:20px 32px;border-radius:0 0 12px 12px;font-family:${FONT};font-size:12px;line-height:18px;color:${COLORS.muted};">
          ${footerLines}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
};

const renderText = (doc: EmailDocument, ctx: RenderContext): string => {
  const { brand } = ctx;
  const lines: string[] = [brand.storeName, '', doc.title, '', greetingLine(ctx.firstName), ''];

  for (const paragraph of doc.paragraphs) {
    lines.push(paragraph, '');
  }

  if (doc.code) {
    lines.push(`Code: ${doc.code.value}`, doc.code.caption, '');
  }

  if (doc.items?.length) {
    lines.push('Items', '-----');
    for (const item of doc.items) {
      const options = item.options ? ` (${item.options})` : '';
      lines.push(`- ${item.name}${options} x${item.quantity}: ${formatPkr(item.amount)}`);
    }
    if (doc.total) {
      lines.push(`${doc.total.label}: ${formatPkr(doc.total.amount)}`);
    }
    lines.push('');
  }

  if (doc.cta) {
    lines.push(`${doc.cta.label}: ${joinUrl(brand.frontendUrl, doc.cta.path)}`, '');
  }

  lines.push(`The ${brand.storeName} team`, '', '--');
  if (brand.supportEmail) lines.push(`Questions? Contact us at ${brand.supportEmail}.`);
  if (brand.supportAddress) lines.push(brand.supportAddress);
  lines.push('This is an automated message. Please do not reply to it.', sentOn(ctx.sentAt));

  return lines.join('\n');
};

/** Renders one document to the subject, plain-text and HTML parts used by the outbox. */
export const renderEmail = (doc: EmailDocument, ctx: RenderContext): RenderedEmail => ({
  subject: doc.subject,
  body: renderText(doc, ctx),
  html: renderHtml(doc, ctx),
});
