/**
 * MolEats backend – emails (MailApp, sent from the admin account).
 * Every user-provided value is HTML-escaped; subjects are single-line.
 * Phase 6 adds the outbox with priorities; until then only account emails are sent.
 */

var MAIL_TEXT = {
  en: {
    signinSubject: 'Sign in to MolEats',
    signinIntro: 'Tap the button to sign in to MolEats:',
    signinButton: 'Sign in',
    codeIntro: 'Or enter this code in the app:',
    validFor: function (t) { return 'The link and the code work once and expire in ' + t + '.'; },
    notYou: 'If you didn’t ask for this, you can ignore this email.',
    joinSubject: function (name) { return 'MolEats: ' + name + ' wants to join'; },
    joinIntro: function (name, email) { return name + ' (' + email + ') asked to join MolEats.'; },
    joinNote: 'Their note:',
    joinButton: 'Review request',
    joinValid: function (d) { return 'The review link works once and expires in ' + d + ' days.'; },
    welcomeSubject: 'Welcome to MolEats',
    welcomeIntro: function (name) { return 'Hi ' + name + ', your request was approved. Tap the button to sign in:'; },
    minutes: function (n) { return n + ' minutes'; },
    hours: function (n) { return n + ' hours'; }
  },
  de: {
    signinSubject: 'Bei MolEats anmelden',
    signinIntro: 'Tippe auf den Button, um dich bei MolEats anzumelden:',
    signinButton: 'Anmelden',
    codeIntro: 'Oder gib diesen Code in der App ein:',
    validFor: function (t) { return 'Link und Code funktionieren einmal und laufen in ' + t + ' ab.'; },
    notYou: 'Falls du das nicht angefordert hast, kannst du diese E-Mail ignorieren.',
    joinSubject: function (name) { return 'MolEats: ' + name + ' möchte beitreten'; },
    joinIntro: function (name, email) { return name + ' (' + email + ') möchte MolEats beitreten.'; },
    joinNote: 'Nachricht:',
    joinButton: 'Anfrage prüfen',
    joinValid: function (d) { return 'Der Link funktioniert einmal und läuft in ' + d + ' Tagen ab.'; },
    welcomeSubject: 'Willkommen bei MolEats',
    welcomeIntro: function (name) { return 'Hallo ' + name + ', deine Anfrage wurde angenommen. Tippe auf den Button, um dich anzumelden:'; },
    minutes: function (n) { return n + ' Minuten'; },
    hours: function (n) { return n + ' Stunden'; }
  }
};

function mailText_(lang) {
  return MAIL_TEXT[lang === 'de' ? 'de' : 'en'];
}

function ensureMailQuota_() {
  if (MailApp.getRemainingDailyQuota() < 1) {
    throw apiError_('email_quota', 'The daily email limit is reached. Please try again tomorrow.');
  }
}

function sendMail_(to, subject, text, html) {
  ensureMailQuota_();
  MailApp.sendEmail({
    to: to,
    subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
    body: text,
    htmlBody: html,
    name: 'MolEats'
  });
}

function appUrl_(hashPath) {
  return requireProp_('APP_URL').replace(/#.*$/, '').replace(/\/?$/, '/') + '#' + hashPath;
}

/**
 * Minimal, email-client-safe HTML. parts: [{text}|{heading}|{list:[…]}|{button:{url,label}}|{link:{url,label}}|{code}|{quote}|{small}]
 * – all values escaped here.
 */
function mailHtml_(parts) {
  var body = parts.map(function (p) {
    if (p.button) {
      return '<p style="margin:24px 0"><a href="' + escapeHtml_(p.button.url) + '" style="background:#d9482b;color:#fff;' +
        'padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block">' +
        escapeHtml_(p.button.label) + '</a></p>';
    }
    if (p.code) {
      return '<p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:8px 0 20px">' + escapeHtml_(p.code) + '</p>';
    }
    if (p.quote) {
      return '<blockquote style="margin:8px 0 16px;padding:8px 14px;border-left:3px solid #e7e1d8;color:#444;white-space:pre-wrap">' +
        escapeHtml_(p.quote) + '</blockquote>';
    }
    if (p.heading) return '<p style="font-weight:700;margin:20px 0 4px">' + escapeHtml_(p.heading) + '</p>';
    if (p.list) {
      return '<ul style="margin:0 0 12px;padding-left:20px">' +
        p.list.map(function (x) { return '<li style="margin:4px 0">' + escapeHtml_(x) + '</li>'; }).join('') + '</ul>';
    }
    if (p.link) {
      return '<p style="font-size:13px"><a href="' + escapeHtml_(p.link.url) + '" style="color:#6b665e">' + escapeHtml_(p.link.label) + '</a></p>';
    }
    if (p.small) return '<p style="color:#6b665e;font-size:13px">' + escapeHtml_(p.small) + '</p>';
    return '<p>' + escapeHtml_(p.text) + '</p>';
  }).join('');
  return '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;' +
    'color:#1f1d1a;max-width:520px">' +
    '<p style="font-size:20px;font-weight:800;color:#d9482b;margin:0 0 16px">MolEats</p>' + body + '</div>';
}

function mailPlain_(parts) {
  return parts.map(function (p) {
    if (p.button) return p.button.label + ': ' + p.button.url;
    if (p.link) return p.link.label + ': ' + p.link.url;
    if (p.heading) return String(p.heading).toUpperCase();
    if (p.list) return p.list.map(function (x) { return '• ' + x; }).join('\n');
    if (p.code) return p.code;
    if (p.quote) return '> ' + String(p.quote).replace(/\n/g, '\n> ');
    return p.small || p.text;
  }).join('\n\n');
}

function sendParts_(to, subject, parts) {
  sendMail_(to, subject, mailPlain_(parts), mailHtml_(parts));
}

function sendSignInMail_(user, lang, token, code, ttlText) {
  var t = mailText_(lang);
  sendParts_(user.email, t.signinSubject, [
    { text: t.signinIntro },
    { button: { url: appUrl_('/signin/' + token), label: t.signinButton } },
    { text: t.codeIntro },
    { code: code.slice(0, 3) + ' ' + code.slice(3) },
    { small: t.validFor(ttlText) },
    { small: t.notYou }
  ]);
}

function sendWelcomeMail_(user, token, code) {
  var t = mailText_(user.lang);
  sendParts_(user.email, t.welcomeSubject, [
    { text: t.welcomeIntro(user.name) },
    { button: { url: appUrl_('/signin/' + token), label: t.signinButton } },
    { text: t.codeIntro },
    { code: code.slice(0, 3) + ' ' + code.slice(3) },
    { small: t.validFor(t.hours(WELCOME_TTL_H)) }
  ]);
}

function sendJoinRequestMail_(admin, user, token) {
  var t = mailText_(admin.lang);
  var parts = [{ text: t.joinIntro(user.name, user.email) }];
  if (user.requestNote) parts.push({ text: t.joinNote }, { quote: user.requestNote });
  parts.push({ button: { url: appUrl_('/review/' + token), label: t.joinButton } }, { small: t.joinValid(APPROVAL_TTL_D) });
  sendParts_(admin.email, t.joinSubject(user.name), parts);
}
