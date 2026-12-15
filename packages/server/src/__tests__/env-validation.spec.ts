import { validateEnvironment } from '../config/env.validation';

const validProduction = {
  NODE_ENV: 'production',
  SERVICECHECK_MODE: 'true',
  SERVICECHECK_SESSION_SECRET: 'session-secret-with-at-least-32-characters',
  SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32, 4).toString('base64'),
  MONGODB_URI: 'mongodb://servicecheck:mongodb-password-strong@mongodb:27017/chanl-eval',
  REDIS_URL: 'redis://default:redis-password-strong@redis:6379',
};

describe('ServiceCheck production environment validation', () => {
  it('accepts strong production secrets', () => {
    expect(() => validateEnvironment(validProduction)).not.toThrow();
  });

  it.each([
    ['SERVICECHECK_SESSION_SECRET', 'short'],
    ['SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY', 'not-32-bytes'],
    ['MONGODB_URI', 'mongodb://servicecheck:short@mongodb:27017/chanl-eval'],
    ['REDIS_URL', 'redis://default:short@redis:6379'],
  ])('fails closed when %s is missing or weak', (name, value) => {
    expect(() => validateEnvironment({ ...validProduction, [name]: value })).toThrow();
  });
});
