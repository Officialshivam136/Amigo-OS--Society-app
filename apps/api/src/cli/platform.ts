/**
 * Operator CLI (run from the compiled build):
 *   node dist/cli/platform.js create-platform-admin --mobile +919876543210 [--name "Asha"]
 *   node dist/cli/platform.js create-society --name "Green Meadows" --code GREEN-MEADOWS \
 *        --admin-mobile +919812345678 --admin-name "Ravi Kumar" [--city Bengaluru --state Karnataka --pincode 560001]
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { INDIAN_MOBILE } from '../auth/auth.dto';
import { PlatformService } from '../platform/platform.service';

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i] ?? '';
  }
  return out;
}

function need(args: Record<string, string>, key: string): string {
  if (!args[key]) throw new Error(`Missing --${key}`);
  return args[key];
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const platform = app.get(PlatformService);
    if (command === 'create-platform-admin') {
      const mobile = need(args, 'mobile');
      if (!INDIAN_MOBILE.test(mobile)) throw new Error('--mobile must look like +919876543210');
      console.log(await platform.grantPlatformAdmin(mobile, args.name));
    } else if (command === 'create-society') {
      const adminMobile = need(args, 'admin-mobile');
      if (!INDIAN_MOBILE.test(adminMobile))
        throw new Error('--admin-mobile must look like +919876543210');
      console.log(
        await platform.createSociety(
          {
            name: need(args, 'name'),
            code: need(args, 'code'),
            city: args.city,
            state: args.state,
            pincode: args.pincode,
            admin_mobile: adminMobile,
            admin_name: need(args, 'admin-name'),
          },
          null,
        ),
      );
    } else {
      throw new Error('Commands: create-platform-admin | create-society');
    }
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
