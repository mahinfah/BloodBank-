import Joi from 'joi';

const secret = Joi.string()
  .min(32)
  .invalid('change_me_to_a_long_random_string_please')
  .required();

/** Needed only when phones are checked through WhatsApp. */
const forWhatsApp = (rule: Joi.StringSchema) =>
  Joi.when('PHONE_CHECK', {
    is: 'whatsapp',
    // oxlint-disable-next-line unicorn/no-thenable -- this is how Joi writes conditions
    then: rule.required(),
    otherwise: Joi.string().allow('').default(''),
  });

/** The app refuses to start when a needed setting is missing or still a placeholder. */
export const envSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().default(3000),
  CORS_ORIGIN: Joi.string().default('http://localhost:5173'),
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().invalid('change_me').required(),
  DB_NAME: Joi.string().required(),
  JWT_SECRET: secret,
  JWT_EXPIRES_IN: Joi.string().default('1h'),
  BCRYPT_SALT_ROUNDS: Joi.number().min(4).max(15).default(10),
  INVITE_TTL_HOURS: Joi.number().positive().default(72),
  VOID_WINDOW_HOURS: Joi.number().positive().default(24),
  JOBS_ENABLED: Joi.boolean().default(true),
  JOBS_INTERVAL_SECONDS: Joi.number().min(1).default(10),
  // How phones are checked. "console" prints codes in the server log, so it is
  // refused in production. "whatsapp" is free: the person sends us the code.
  PHONE_CHECK: Joi.string()
    .valid('none', 'console', 'whatsapp')
    .default('none')
    .when('NODE_ENV', {
      is: 'production',
      // oxlint-disable-next-line unicorn/no-thenable -- this is how Joi writes conditions
      then: Joi.invalid('console').messages({
        'any.invalid': 'PHONE_CHECK must be none or whatsapp in production',
      }),
    }),
  WHATSAPP_NUMBER: forWhatsApp(Joi.string().pattern(/^[1-9]\d{7,14}$/)),
  WHATSAPP_APP_SECRET: forWhatsApp(Joi.string().min(16)),
  WHATSAPP_VERIFY_TOKEN: forWhatsApp(Joi.string().min(16)),
  MAIL_HOST: Joi.string().allow('').default(''),
  MAIL_PORT: Joi.number().default(587),
  MAIL_USER: Joi.string().allow('').default(''),
  MAIL_PASS: Joi.string().allow('').default(''),
  MAIL_FROM: Joi.string().allow('').default(''),
  VAPID_PUBLIC_KEY: Joi.string().allow('').default(''),
  VAPID_PRIVATE_KEY: Joi.string().allow('').default(''),
  VAPID_SUBJECT: Joi.string().allow('').default(''),
}).unknown(true);
