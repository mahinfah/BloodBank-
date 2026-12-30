import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import type { AuthActor } from '../common/utils/hospital-scope.js';
import { Setting } from '../db/index.js';
import {
  isRuleKey,
  ruleProblem,
  RULES,
  startingRules,
  type Rules,
} from './rules.js';

@Injectable()
export class SettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async rules(
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Rules> {
    const rules = startingRules() as unknown as Record<string, unknown>;
    for (const row of await manager.find(Setting)) {
      if (isRuleKey(row.key)) rules[row.key] = row.value;
    }
    return rules as unknown as Rules;
  }

  async list() {
    const rules = await this.rules();
    return Object.entries(RULES).map(([key, info]) => ({
      key,
      value: rules[key as keyof Rules],
      startingValue: info.start,
      about: info.about,
      bloodBankMustConfirm: info.mustConfirm ?? false,
    }));
  }

  set(key: string, value: number | number[], actor: AuthActor) {
    if (!isRuleKey(key)) throw new NotFoundException('There is no such rule');
    return this.dataSource.transaction(async (manager) => {
      // One rule change at a time, because rules are checked against each other.
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext('settings'))`);
      const rules = await this.rules(manager);
      const problem = ruleProblem(key, value, rules);
      if (problem) throw new BadRequestException(problem);

      await manager.save(Setting, { key, value, updatedById: actor.id });
      await this.audit.log(
        manager,
        actor,
        'SETTING_CHANGED',
        'settings',
        null,
        {
          old: { [key]: rules[key] },
          new: { [key]: value },
        },
      );
      return { key, value };
    });
  }
}
