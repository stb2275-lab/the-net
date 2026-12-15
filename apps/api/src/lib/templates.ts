// Transactional message templates in English and Spanish. Variables are plain text; nothing here is sent until the outbox worker delivers it.
const T = {
  verify_email: {
    en: { subject: 'Confirm your email for THE NET', text: 'Hi {name},\n\nConfirm your email address for THE NET by opening this link within 24 hours:\n{link}\n\nIf you did not create an account, you can ignore this message.' },
    es: { subject: 'Confirme su correo electrónico para THE NET', text: 'Hola {name}:\n\nConfirme su dirección de correo electrónico para THE NET abriendo este enlace dentro de las próximas 24 horas:\n{link}\n\nSi usted no creó una cuenta, puede ignorar este mensaje.' },
  },
  reset_password: {
    en: { subject: 'Reset your THE NET password', text: 'Hi {name},\n\nSomeone asked to reset the password for your THE NET account. Open this link within one hour to choose a new password:\n{link}\n\nIf this was not you, ignore this message. Your password stays the same.' },
    es: { subject: 'Restablezca su contraseña de THE NET', text: 'Hola {name}:\n\nAlguien solicitó restablecer la contraseña de su cuenta de THE NET. Abra este enlace dentro de una hora para elegir una contraseña nueva:\n{link}\n\nSi no fue usted, ignore este mensaje. Su contraseña no cambiará.' },
  },
  application_received: {
    en: { subject: 'We received your THE NET application', text: 'Hi {name},\n\nThank you for applying for membership in THE NET for {business}. The membership office will review your application and contact you with a decision.' },
    es: { subject: 'Recibimos su solicitud para THE NET', text: 'Hola {name}:\n\nGracias por solicitar la membresía de THE NET para {business}. La oficina de membresías revisará su solicitud y le comunicará la decisión.' },
  },
  application_approved: {
    en: { subject: 'Your THE NET membership was approved', text: 'Hi {name},\n\n{business} has been approved for membership in THE NET. Sign in to choose your membership plan and finish setting up your business page:\n{link}' },
    es: { subject: 'Su membresía de THE NET fue aprobada', text: 'Hola {name}:\n\n{business} fue aprobada como miembro de THE NET. Inicie sesión para elegir su plan de membresía y terminar de configurar la página de su negocio:\n{link}' },
  },
  application_rejected: {
    en: { subject: 'Update on your THE NET application', text: 'Hi {name},\n\nThe membership office reviewed the application for {business} and was not able to approve it at this time.\n\n{note}' },
    es: { subject: 'Actualización sobre su solicitud a THE NET', text: 'Hola {name}:\n\nLa oficina de membresías revisó la solicitud de {business} y no pudo aprobarla en este momento.\n\n{note}' },
  },
  membership_suspended: {
    en: { subject: 'Your THE NET membership is paused', text: 'Hi {name},\n\nMembership for {business} is paused. Contact the membership office to restore access.' },
    es: { subject: 'Su membresía de THE NET está en pausa', text: 'Hola {name}:\n\nLa membresía de {business} está en pausa. Comuníquese con la oficina de membresías para restablecer el acceso.' },
  },
  event_registration_guest: {
    en: { subject: "You're registered: {title}", text: 'Hi {name},\n\nYou are registered for {title}.\nEvent details: {link}\nYour ticket: {ticket}\n\nShow the ticket code at check-in.' },
    es: { subject: 'Su registro está confirmado: {title}', text: 'Hola {name}:\n\nUsted está registrado para {title}.\nDetalles del evento: {link}\nSu boleto: {ticket}\n\nMuestre el código del boleto al registrarse en el evento.' },
  },
} as const;

export type TemplateKey = keyof typeof T;
export function renderTemplate(key: TemplateKey, locale: 'en' | 'es', vars: Record<string, string>) {
  const t = T[key][locale] ?? T[key].en;
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
  return { subject: fill(t.subject), text: fill(t.text) };
}
