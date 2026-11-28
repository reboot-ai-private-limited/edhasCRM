import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import { findConfigDefinition } from '@/modules/config/domain/configDefinitions.js';
import { logger } from '@/shared/logging/logger.js';
import { AUTO_APPROVE_KEY, LEGACY_KEY, planDcrApprovalSwitch } from './dcrApprovalSwitchMigration.js';

/**
 * One-off, idempotent (decision-log 2026-11-23): the daily report's own switch `DCR_APPROVAL_REQUIRED` is folded into
 * `APPROVAL_AUTO_APPROVE_KINDS`. A database where it was turned off gets `DCR` in that list, so daily reports keep being approved the
 * moment they are sent. Run it before the new code starts, or together with it.
 *
 * `--apply` then deletes the old row, so the retired setting is gone from the database. Only do that where nothing from before this
 * change still runs (code that old still reads the key, and a missing key is a fault there); the dry run says whether the row exists.
 *
 *   pnpm --filter @edhas/api migrate:dcr-approval                dry run — says what it would write, changes nothing
 *   pnpm --filter @edhas/api migrate:dcr-approval -- --apply     writes
 */
async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  try {
    const configs = mongoose.connection.db!.collection('systemconfigs');
    const legacy = ((await configs.findOne({ key: LEGACY_KEY })) as { value?: string } | null)?.value ?? null;
    const list = ((await configs.findOne({ key: AUTO_APPROVE_KEY })) as { value?: string } | null)?.value ?? null;
    const plan = planDcrApprovalSwitch(legacy, list);
    logger.info({ host: mongoose.connection.host, db: mongoose.connection.name, mode: apply ? 'APPLY' : 'dry run', legacy, autoApproveList: list, plan, legacyRowWillBeDeleted: legacy !== null }, 'dcr approval switch');
    if (plan.change && apply) {
      const def = findConfigDefinition(AUTO_APPROVE_KEY);
      await configs.updateOne(
        { key: AUTO_APPROVE_KEY },
        // The row is created here if the boot seed has not added it yet, with the fields the seed would give it, so the seed never overwrites the value.
        { $set: { value: plan.value, updatedAt: new Date() }, $setOnInsert: { module: def?.module ?? 'APPROVAL', description: def?.description ?? '', updatedBy: null } },
        { upsert: true },
      );
      const after = ((await configs.findOne({ key: AUTO_APPROVE_KEY })) as { value?: string } | null)?.value;
      logger.info({ autoApproveList: after }, 'written');
    }
    if (apply && legacy !== null) {
      const deleted = await configs.deleteOne({ key: LEGACY_KEY });
      logger.info({ deletedCount: deleted.deletedCount }, `${LEGACY_KEY} row deleted`);
    }
    if (!apply && (plan.change || legacy !== null)) logger.info('Run again with --apply to write.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  logger.error({ err }, 'dcr approval switch migration failed');
  process.exit(1);
});
