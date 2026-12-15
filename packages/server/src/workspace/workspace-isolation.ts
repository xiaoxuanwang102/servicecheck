import { BadRequestException } from '@nestjs/common';
import { FilterQuery, Types } from 'mongoose';

/**
 * Build an unoverrideable workspace filter for every workspace-owned Mongo query.
 * `$and` prevents a caller-supplied filter from replacing workspaceId via object spread.
 */
export function inWorkspace<T>(
  workspaceId: string,
  filter: FilterQuery<T> = {},
): FilterQuery<T> {
  if (!Types.ObjectId.isValid(workspaceId)) {
    throw new BadRequestException('Invalid workspace context');
  }
  return {
    $and: [{ workspaceId: new Types.ObjectId(workspaceId) }, filter],
  } as FilterQuery<T>;
}

export function workspaceObjectId(workspaceId: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(workspaceId)) {
    throw new BadRequestException('Invalid workspace context');
  }
  return new Types.ObjectId(workspaceId);
}

