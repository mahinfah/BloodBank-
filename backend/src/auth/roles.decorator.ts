import { SetMetadata } from '@nestjs/common';
import { Role } from '../db/index.js';

export const ROLES_KEY = 'roles';
/** Only these roles may call the route. Without it, any signed-in person may. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
