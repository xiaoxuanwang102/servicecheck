import { plainToInstance } from 'class-transformer';
import {
  IsBooleanString,
  IsNumberString,
  IsOptional,
  IsString,
  IsUrl,
  validateSync,
} from 'class-validator';

/**
 * Runtime configuration, validated once at boot.
 *
 * Reading `process.env` at each use site means nothing states what the application needs, nothing
 * checks it, and a malformed value surfaces later as a confusing runtime error far from its cause.
 * Declaring it here gives one place to look and fails the process immediately when something is
 * missing or wrong.
 */
export class EnvironmentVariables {
  @IsOptional()
  @IsNumberString({}, { message: 'PORT must be a number' })
  PORT?: string;

  @IsOptional()
  @IsString()
  MONGODB_URI?: string;

  @IsOptional()
  @IsString()
  REDIS_URL?: string;

  @IsOptional()
  @IsBooleanString({
    message: 'CHANL_EVAL_REQUIRE_API_KEY must be "true" or "false"',
  })
  CHANL_EVAL_REQUIRE_API_KEY?: string;

  /** "false" skips the demo personas, scorecard, prompts and scenarios seeded on boot (default true). */
  @IsOptional()
  @IsBooleanString({ message: 'CHANL_EVAL_SEED_DEFAULTS must be "true" or "false"' })
  CHANL_EVAL_SEED_DEFAULTS?: string;

  /** Enable anonymous ServiceCheck workspaces and enforce a valid workspace cookie. */
  @IsOptional()
  @IsBooleanString({ message: 'SERVICECHECK_MODE must be "true" or "false"' })
  SERVICECHECK_MODE?: string;

  /** HMAC secret for signed anonymous-session cookies (minimum 32 chars in production). */
  @IsOptional()
  @IsString()
  SERVICECHECK_SESSION_SECRET?: string;

  /** Base64-encoded 32-byte key used only for AES-256-GCM credential envelopes. */
  @IsOptional()
  @IsString()
  SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_CREDENTIAL_TTL_SECONDS must be a number' })
  SERVICECHECK_CREDENTIAL_TTL_SECONDS?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_IP_REQUESTS_PER_MINUTE must be a number' })
  SERVICECHECK_IP_REQUESTS_PER_MINUTE?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_WORKSPACE_REQUESTS_PER_MINUTE must be a number' })
  SERVICECHECK_WORKSPACE_REQUESTS_PER_MINUTE?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_WORKSPACES_PER_IP_PER_DAY must be a number' })
  SERVICECHECK_WORKSPACES_PER_IP_PER_DAY?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_DAILY_TASK_LIMIT must be a number' })
  SERVICECHECK_DAILY_TASK_LIMIT?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_GLOBAL_TASK_CONCURRENCY must be a number' })
  SERVICECHECK_GLOBAL_TASK_CONCURRENCY?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_TASK_LEASE_SECONDS must be a number' })
  SERVICECHECK_TASK_LEASE_SECONDS?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'SERVICECHECK_CLEANUP_INTERVAL_SECONDS must be a number' })
  SERVICECHECK_CLEANUP_INTERVAL_SECONDS?: string;

  @IsOptional()
  @IsString()
  CHANL_OPENAI_API_KEY?: string;

  /** Model for the OpenAI AI judge, e.g. gpt-4o. Default: the agent under test's model. */
  @IsOptional()
  @IsString()
  CHANL_JUDGE_MODEL?: string;

  @IsOptional()
  @IsString()
  CHANL_ANTHROPIC_API_KEY?: string;

  /** Conversations one server runs at the same time (default 5). */
  @IsOptional()
  @IsNumberString({}, { message: 'CHANL_EXECUTION_CONCURRENCY must be a number' })
  CHANL_EXECUTION_CONCURRENCY?: string;

  /** Conversations one server starts per minute (default 60). */
  @IsOptional()
  @IsNumberString({}, { message: 'CHANL_EXECUTION_MAX_PER_MINUTE must be a number' })
  CHANL_EXECUTION_MAX_PER_MINUTE?: string;

  @IsOptional()
  @IsUrl(
    { require_tld: false, require_protocol: true },
    {
      message:
        'CHANL_SIMULATION_BASE_URL must be a URL including protocol, e.g. http://localhost:11434/v1',
    },
  )
  CHANL_SIMULATION_BASE_URL?: string;
}

/**
 * Fails the process on malformed configuration rather than letting it start and misbehave.
 *
 * A mistyped simulation host is the motivating case: without this the server boots, every run
 * silently falls back to the provider's public endpoint, and the operator sees a bill instead of an
 * error.
 */
export function validateEnvironment(config: Record<string, unknown>) {
  const parsed = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
    excludeExtraneousValues: false,
  });

  const errors = validateSync(parsed, { skipMissingProperties: true });

  if (errors.length > 0) {
    const problems = errors
      .flatMap((e) => Object.values(e.constraints ?? {}))
      .map((m) => `  - ${m}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}\n`);
  }

  if (
    config.NODE_ENV === 'production' &&
    config.SERVICECHECK_MODE === 'true' &&
    (typeof config.SERVICECHECK_SESSION_SECRET !== 'string' ||
      config.SERVICECHECK_SESSION_SECRET.length < 32)
  ) {
    throw new Error(
      'Invalid environment configuration:\n  - SERVICECHECK_SESSION_SECRET must be at least 32 characters in production ServiceCheck mode\n',
    );
  }

  if (config.SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY !== undefined) {
    const decoded = Buffer.from(
      String(config.SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY),
      'base64',
    );
    if (decoded.length !== 32) {
      throw new Error(
        'Invalid environment configuration:\n  - SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY must be base64 for exactly 32 bytes\n',
      );
    }
  }

  if (
    config.NODE_ENV === 'production' &&
    config.SERVICECHECK_MODE === 'true' &&
    !config.SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY
  ) {
    throw new Error(
      'Invalid environment configuration:\n  - SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY is required in production ServiceCheck mode\n',
    );
  }

  if (config.NODE_ENV === 'production' && config.SERVICECHECK_MODE === 'true') {
    for (const [name, fallback] of [
      ['MONGODB_URI', CONFIG_DEFAULTS.MONGODB_URI],
      ['REDIS_URL', CONFIG_DEFAULTS.REDIS_URL],
    ] as const) {
      const raw = String(config[name] || fallback);
      let password = '';
      try {
        password = decodeURIComponent(new URL(raw).password);
      } catch {
        // The URL validator elsewhere will surface malformed values; keep this message actionable.
      }
      if (password.length < 16) {
        throw new Error(
          `Invalid environment configuration:\n  - ${name} must include a password of at least 16 characters in production ServiceCheck mode\n`,
        );
      }
    }
  }

  return parsed;
}

/** Defaults live with the declaration rather than scattered across `||` fallbacks at each read. */
export const CONFIG_DEFAULTS = {
  PORT: 18005,
  MONGODB_URI: 'mongodb://localhost:27217/chanl-eval',
  REDIS_URL: 'redis://localhost:6479',
} as const;
