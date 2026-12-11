import { describe, expect, it } from 'vitest';
import {
  EmailBrand,
  firstNameOf,
  formatOptions,
  formatPkr,
  formatSentAt,
  renderEmail,
  RenderContext,
} from '@/modules/notifications/notification-email';
import { emailTemplates, OrderEmailData } from '@/modules/notifications/notification-templates';

const BRAND: EmailBrand = {
  storeName: 'SS Store',
  frontendUrl: 'https://store.example.com/',
  supportEmail: 'help@example.com',
  supportAddress: 'Plot 12, Karachi',
};

const SENT_AT = new Date('2026-12-12T13:40:00Z'); // 18:40 in Pakistan

const ctx = (firstName: string | null = 'Ayesha'): RenderContext => ({ brand: BRAND, firstName, sentAt: SENT_AT });

const fullOrder: OrderEmailData = {
  orderNumber: 'SSC-1234',
  total: 2450,
  items: [
    { name: 'Cotton Tee', options: 'Color: Red · Size: M', quantity: 2, amount: 1800 },
    { name: 'Notebook', options: '', quantity: 1, amount: 650 },
  ],
};

const emptyOrder: OrderEmailData = { orderNumber: 'SSC-9', total: 0, items: [] };

const allDocuments = (order: OrderEmailData) => [
  emailTemplates.orderPlaced(order),
  emailTemplates.vendorOrderReceived(order),
  emailTemplates.orderAccepted(order),
  emailTemplates.orderDispatched(order),
  emailTemplates.orderDelivered(order),
  emailTemplates.orderCancelled(order),
  emailTemplates.refundApproved('SSC-1234', 1200),
  emailTemplates.refundPaid('SSC-1234', 1200),
  emailTemplates.cardActivated('4567'),
];

describe('email templates', () => {
  it('render with complete data and with no items, without throwing', () => {
    for (const order of [fullOrder, emptyOrder]) {
      for (const doc of allDocuments(order)) {
        expect(() => renderEmail(doc, ctx())).not.toThrow();
      }
    }
  });

  it('never show a raw placeholder, undefined or null, in either part', () => {
    for (const doc of allDocuments(fullOrder)) {
      for (const firstName of ['Ayesha', null]) {
        const rendered = renderEmail(doc, ctx(firstName));
        for (const part of [rendered.subject, rendered.body, rendered.html]) {
          expect(part).not.toContain('{{');
          expect(part).not.toMatch(/\bundefined\b/);
          expect(part).not.toMatch(/\bnull\b/);
        }
      }
    }
  });

  it('puts the order number and total in the plain-text alternative', () => {
    const rendered = renderEmail(emailTemplates.orderPlaced(fullOrder), ctx());
    expect(rendered.body).toContain('SSC-1234');
    expect(rendered.body).toContain('PKR 2,450.00');
    expect(rendered.html).toContain('SSC-1234');
    expect(rendered.html).toContain('PKR 2,450.00');
  });

  it('keeps the subject short and free of emoji and capitals-only words', () => {
    for (const doc of allDocuments(fullOrder)) {
      expect(doc.subject.length).toBeLessThanOrEqual(80);
      expect(doc.subject).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
      expect(doc.subject).not.toMatch(/\b[A-Z]{4,}\b/);
    }
  });
});

describe('escaping', () => {
  it('escapes injected markup in a customer name and product name', () => {
    const order: OrderEmailData = {
      orderNumber: 'SSC-1',
      total: 100,
      items: [{ name: '<img src=x onerror=alert(1)>', options: '', quantity: 1, amount: 100 }],
    };
    const doc = emailTemplates.orderPlaced(order);
    const rendered = renderEmail(doc, ctx('<script>alert(1)</script>'));

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<img src=x');
    expect(rendered.html).toContain('&lt;script&gt;');
    expect(rendered.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes option values and reasons inside the HTML', () => {
    const order: OrderEmailData = {
      orderNumber: 'SSC-2',
      total: 50,
      items: [{ name: 'Pen', options: 'Color: "<b>x</b>"', quantity: 1, amount: 50 }],
    };
    const rendered = renderEmail(emailTemplates.orderDispatched(order), ctx());
    expect(rendered.html).not.toContain('<b>x</b>');
    expect(rendered.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('escapes a brand value in the footer', () => {
    const rendered = renderEmail(emailTemplates.cardActivated('4567'), {
      ...ctx(),
      brand: { ...BRAND, supportAddress: '<i>Office</i>' },
    });
    expect(rendered.html).toContain('&lt;i&gt;Office&lt;/i&gt;');
  });
});

describe('layout', () => {
  it('greets by first name, and falls back to Hello when the name is unknown', () => {
    const doc = emailTemplates.orderDelivered(fullOrder);
    expect(renderEmail(doc, ctx('Ayesha')).body).toContain('Hi Ayesha,');
    expect(renderEmail(doc, ctx(null)).body).toContain('Hello,');
    expect(renderEmail(doc, ctx(null)).html).toContain('Hello,');
  });

  it('uses table-based HTML with no images, external stylesheets or scripts', () => {
    const { html } = renderEmail(emailTemplates.orderPlaced(fullOrder), ctx());
    expect(html).toContain('<table');
    expect(html).toContain('role="presentation"');
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain('max-width:600px');
    expect(html).toContain('@media only screen and (max-width: 620px)');
  });

  it('shows the item options and quantity in the order table', () => {
    const { html, body } = renderEmail(emailTemplates.orderPlaced(fullOrder), ctx());
    expect(html).toContain('Color: Red · Size: M');
    expect(body).toContain('Cotton Tee (Color: Red · Size: M) x2: PKR 1,800.00');
    expect(body).toContain('Notebook x1: PKR 650.00');
  });

  it('builds call-to-action links from the store URL without a double slash', () => {
    const rendered = renderEmail(emailTemplates.orderPlaced(fullOrder), ctx());
    expect(rendered.html).toContain('href="https://store.example.com/customer/orders"');
    expect(rendered.body).toContain('https://store.example.com/customer/orders');
    expect(rendered.body).not.toContain('com//');
  });

  it('has no call-to-action for the card activation email', () => {
    const rendered = renderEmail(emailTemplates.cardActivated('4567'), ctx());
    expect(rendered.html).not.toContain('href=');
  });

  it('shows the support email once in the footer and never a customer address', () => {
    const rendered = renderEmail(emailTemplates.orderPlaced(fullOrder), ctx());
    expect(rendered.body.match(/@/g)).toHaveLength(1);
    expect(rendered.html.replace(/@media/g, '').match(/@/g)).toHaveLength(1);
    expect(rendered.body).not.toContain('buyer@');
  });

  it('omits the footer contact lines when the brand has none', () => {
    const rendered = renderEmail(emailTemplates.cardActivated('4567'), {
      ...ctx(),
      brand: { ...BRAND, supportEmail: '', supportAddress: '' },
    });
    expect(rendered.body).not.toContain('Contact us');
    expect(rendered.html).not.toContain('Contact us');
  });

  it('shows the store name in the header and sign-off', () => {
    const rendered = renderEmail(emailTemplates.orderDispatched(fullOrder), ctx());
    expect(rendered.html).toContain('SS Store');
    expect(rendered.body).toContain('The SS Store team');
  });

  it('never shows the full card number, only the last four digits', () => {
    const rendered = renderEmail(emailTemplates.cardActivated('4567'), ctx());
    expect(rendered.body).toContain('ending 4567');
    expect(rendered.html).toContain('ending 4567');
  });
});

describe('vendor and partial emails', () => {
  it('sums the vendor subtotal from the lines it is given', () => {
    const rendered = renderEmail(emailTemplates.vendorOrderReceived(fullOrder), ctx());
    expect(rendered.body).toContain('Subtotal: PKR 2,450.00');
  });
});

describe('formatting', () => {
  it('formats money as PKR with two decimals and thousands separators', () => {
    expect(formatPkr(1200)).toBe('PKR 1,200.00');
    expect(formatPkr(0)).toBe('PKR 0.00');
  });

  it('formats the sent time in Pakistan time', () => {
    const text = formatSentAt(SENT_AT);
    expect(text).toContain('Dec 2026');
    expect(text).toContain('6:40');
    expect(text.endsWith('PKT')).toBe(true);
  });

  it('takes the first word of a full name, or null when there is none', () => {
    expect(firstNameOf('  Ayesha Khan ')).toBe('Ayesha');
    expect(firstNameOf('')).toBeNull();
    expect(firstNameOf(null)).toBeNull();
  });

  it('formats option attributes as name and value pairs', () => {
    expect(formatOptions({ Color: 'Red', Size: 'M' })).toBe('Color: Red · Size: M');
    expect(formatOptions({})).toBe('');
    expect(formatOptions(null)).toBe('');
  });
});
